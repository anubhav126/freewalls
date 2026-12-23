import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { verifyFirebaseUser } from './api/_lib/firebaseServer.js';
import {
  AnalyzeImageHttpError,
  analyzeImagePayload,
} from './api/_lib/imageVision.js';
import { sanitizeAndVerifyImage } from './api/_lib/locationSanitizer.js';
import { GET as getThumb } from './api/thumb.js';
import { generateCleanDerivatives } from './api/_lib/thumbnailer.js';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const ROOT_DIR = process.cwd();
const UPLOADS_DIR = path.resolve(ROOT_DIR, 'uploads');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

interface AuthenticatedRequest extends Request {
  authUid?: string;
}

function createFirebaseAuthMiddleware(unverifiedStatus: 401 | 403) {
  return async function requireAuth(
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      const authHeader =
        typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
      const uid = await verifyFirebaseUser(
        new Request(`http://localhost${req.originalUrl || '/api/auth'}`, {
          headers: { authorization: authHeader },
        }),
      );
      req.authUid = uid;
      next();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Authentication expired. Please sign in again.';
      const status = message.includes('verified Google account') ? unverifiedStatus : 401;
      res.status(status).json({ error: message });
    }
  };
}

const requireFirebaseAuth = createFirebaseAuthMiddleware(403);
const requireAnalyzeImageAuth = createFirebaseAuthMiddleware(401);

function sanitizeDownloadFilename(rawName: unknown, fallbackExt: string): string {
  const base = typeof rawName === 'string' ? rawName.trim() : 'freewalls-wallpaper';
  const cleaned = base
    .replace(/[^a-zA-Z0-9._-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 72);

  const safeBase = cleaned || 'freewalls-wallpaper';
  const hasMatchingExt = new RegExp(`\\.${fallbackExt}$`, 'i').test(safeBase);
  return hasMatchingExt ? safeBase : `${safeBase}.${fallbackExt}`;
}

const MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  heic: 'image/heic',
  png: 'image/png',
  webp: 'image/webp',
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 25 * 1024 * 1024, // 25 MB full-resolution original upload limit
    files: 1,
  },
});

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');

  app.post(
    '/api/analyze-image',
    requireAnalyzeImageAuth,
    express.json({ limit: '3500kb' }),
    (err: unknown, _req: Request, res: Response, next: NextFunction) => {
      if (!err) {
        next();
        return;
      }
      const errObj = err as { type?: string; status?: number };
      if (errObj.type === 'entity.too.large' || errObj.status === 413) {
        res.status(413).json({ error: 'Image payload exceeds the maximum allowed size.' });
        return;
      }
      res.status(400).json({ error: 'Invalid JSON request body.' });
    },
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const result = await analyzeImagePayload(req.body);
        res.status(200).json(result);
      } catch (err) {
        if (err instanceof AnalyzeImageHttpError) {
          res.status(err.status).json({ error: err.message });
          return;
        }
        res.status(500).json({ error: 'Failed to analyze image.' });
      }
    },
  );

  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get('/api/thumb', async (req, res, next) => {
    try {
      const result = await getThumb(new globalThis.Request(new URL(req.originalUrl, 'http://localhost')));
      result.headers.forEach((value, name) => res.setHeader(name, value));
      res.status(result.status).send(Buffer.from(await result.arrayBuffer()));
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/blob-upload', (_req: Request, res: Response) => {
    res.json({
      storage: 'local',
      configured: true,
    });
  });

  // Upload full-quality original wallpaper image (authenticated)
  app.post(
    '/api/uploads',
    requireFirebaseAuth,
    (req: Request, res: Response, next: NextFunction) => {
      upload.single('file')(req, res, (err: unknown) => {
        if (err instanceof multer.MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            res.status(413).json({ error: 'Image exceeds the 25 MB full-quality upload limit.' });
            return;
          }
          res.status(400).json({ error: err.message });
          return;
        }
        if (err) {
          res.status(400).json({ error: 'Could not process image upload.' });
          return;
        }
        next();
      });
    },
    async (req: AuthenticatedRequest, res: Response) => {
      const file = req.file;
      if (!file || !file.buffer || file.buffer.length === 0) {
        res.status(400).json({ error: 'Please select an image file to upload.' });
        return;
      }

      try {
        // Losslessly strip GPS/XMP/IPTC location tags in memory & verify before writing
        const sanitized = sanitizeAndVerifyImage(new Uint8Array(file.buffer));
        const id = crypto.randomUUID();
        const filename = `clean-${id}.${sanitized.ext}`;
        const targetPath = path.resolve(UPLOADS_DIR, filename);
        if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
          res.status(400).json({ error: 'Invalid upload destination.' });
          return;
        }

        const { thumbnail, preview } = await generateCleanDerivatives(sanitized.buffer);
        fs.writeFileSync(targetPath, sanitized.buffer);
        fs.writeFileSync(path.join(UPLOADS_DIR, `thumb-${id}.webp`), thumbnail.buffer);
        fs.writeFileSync(path.join(UPLOADS_DIR, `preview-${id}.webp`), preview.buffer);

        res.status(201).json({
          imageUrl: `/api/uploads/${filename}`,
          thumbnailUrl: `/api/uploads/thumb-${id}.webp`,
          previewUrl: `/api/uploads/preview-${id}.webp`,
          filename,
          fileSizeBytes: sanitized.buffer.length,
          mimeType: sanitized.mime,
          status: 'published',
        });
      } catch (err) {
        res.status(422).json({
          error:
            err instanceof Error
              ? err.message
              : 'Unsupported or corrupt image format. Only JPEG, HEIC, PNG, and WebP are allowed.',
        });
      }
    },
  );

  // Serve full-quality clean image (supports ?download=1&name=... for original file download)
  app.get('/api/uploads/:filename', (req: Request, res: Response) => {
    const filename = String(req.params.filename || '');
    if (!/^(?:(?:clean|thumb|preview)-)?[a-f0-9-]{36}\.(jpg|jpeg|heic|png|webp)$/i.test(filename)) {
      res.status(400).json({ error: 'Invalid file identifier.' });
      return;
    }

    const resolvedPath = path.resolve(UPLOADS_DIR, filename);
    if (!resolvedPath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolvedPath)) {
      res.status(404).json({ error: 'Wallpaper file not found.' });
      return;
    }

    const ext = path.extname(filename).slice(1).toLowerCase();
    const mime = MIME_BY_EXT[ext] || 'application/octet-stream';

    res.setHeader('Content-Type', mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');

    if (req.query.download === '1') {
      const downloadName = sanitizeDownloadFilename(req.query.name, ext);
      res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
    }

    res.sendFile(resolvedPath);
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Free Walls server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Free Walls server:', err);
  process.exit(1);
});
