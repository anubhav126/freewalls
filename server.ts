import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { createRemoteJWKSet, jwtVerify } from 'jose';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const ROOT_DIR = process.cwd();
const UPLOADS_DIR = path.resolve(ROOT_DIR, 'uploads');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

interface FirebaseAppletConfig {
  projectId: string;
}

function loadFirebaseProjectId(): string {
  const configPath = path.resolve(ROOT_DIR, 'firebase-applet-config.json');
  const raw = fs.readFileSync(configPath, 'utf8');
  const parsed = JSON.parse(raw) as FirebaseAppletConfig;
  if (!parsed.projectId || typeof parsed.projectId !== 'string') {
    throw new Error('Missing projectId in firebase-applet-config.json');
  }
  return parsed.projectId;
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();
const FIREBASE_JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'),
);

interface AuthenticatedRequest extends Request {
  authUid?: string;
}

async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sign in with Google to upload wallpapers.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Missing authentication token.' });
    return;
  }

  try {
    const { payload } = await jwtVerify(token, FIREBASE_JWKS, {
      issuer: `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`,
      audience: FIREBASE_PROJECT_ID,
    });

    if (typeof payload.sub !== 'string' || !payload.sub) {
      res.status(401).json({ error: 'Invalid authentication token.' });
      return;
    }

    if (payload.email_verified !== true) {
      res.status(403).json({ error: 'A verified Google account is required to upload.' });
      return;
    }

    req.authUid = payload.sub;
    next();
  } catch {
    res.status(401).json({ error: 'Authentication expired. Please sign in again.' });
  }
}

interface DetectedImageType {
  ext: string;
  mime: string;
}

function detectImageFromMagicBytes(buf: Buffer): DetectedImageType | null {
  if (buf.length < 12) return null;

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: 'png', mime: 'image/png' };
  }

  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }

  // AVIF: ....ftypavif or ....ftypavis
  const boxType = buf.subarray(4, 8).toString('ascii');
  const brand = buf.subarray(8, 12).toString('ascii');
  if (boxType === 'ftyp' && (brand === 'avif' || brand === 'avis' || brand === 'mif1')) {
    return { ext: 'avif', mime: 'image/avif' };
  }

  return null;
}

function sanitizeDownloadFilename(rawName: unknown, fallbackExt: string): string {
  const base = typeof rawName === 'string' ? rawName.trim() : 'aperture-wallpaper';
  const cleaned = base
    .replace(/[^a-zA-Z0-9._-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 72);

  const safeBase = cleaned || 'aperture-wallpaper';
  const hasMatchingExt = new RegExp(`\\.${fallbackExt}$`, 'i').test(safeBase);
  return hasMatchingExt ? safeBase : `${safeBase}.${fallbackExt}`;
}

const MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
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
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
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
    (req: AuthenticatedRequest, res: Response) => {
      const file = req.file;
      if (!file || !file.buffer || file.buffer.length === 0) {
        res.status(400).json({ error: 'Please select an image file to upload.' });
        return;
      }

      const detected = detectImageFromMagicBytes(file.buffer);
      if (!detected) {
        res.status(415).json({
          error: 'Unsupported image format. Please upload a JPEG, PNG, WebP, or AVIF photograph.',
        });
        return;
      }

      const filename = `${crypto.randomUUID()}.${detected.ext}`;
      const targetPath = path.resolve(UPLOADS_DIR, filename);
      if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
        res.status(400).json({ error: 'Invalid upload destination.' });
        return;
      }

      fs.writeFileSync(targetPath, file.buffer);

      res.status(201).json({
        imageUrl: `/api/uploads/${filename}`,
        filename,
        fileSizeBytes: file.buffer.length,
        mimeType: detected.mime,
      });
    },
  );

  // Serve full-quality uploaded image (supports ?download=1&name=... for original file download)
  app.get('/api/uploads/:filename', (req: Request, res: Response) => {
    const filename = String(req.params.filename || '');
    if (!/^[a-f0-9-]{36}\.(jpg|jpeg|png|webp|avif)$/i.test(filename)) {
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

  // Full-quality download endpoint for bundled curated wallpapers
  app.get('/api/download-curated/:filename', (req: Request, res: Response) => {
    const filename = String(req.params.filename || '');
    if (!/^[a-z0-9_-]+\.(jpg|jpeg|png|webp)$/i.test(filename)) {
      res.status(400).json({ error: 'Invalid wallpaper filename.' });
      return;
    }

    const candidateDirs = [
      path.resolve(ROOT_DIR, 'src', 'assets', 'images'),
      path.resolve(ROOT_DIR, 'dist', 'src', 'assets', 'images'),
    ];

    let resolvedPath: string | null = null;
    for (const dir of candidateDirs) {
      const candidate = path.resolve(dir, filename);
      if (candidate.startsWith(dir + path.sep) && fs.existsSync(candidate)) {
        resolvedPath = candidate;
        break;
      }
    }

    if (!resolvedPath) {
      res.status(404).json({ error: 'Wallpaper file not found.' });
      return;
    }

    const ext = path.extname(filename).slice(1).toLowerCase();
    const mime = MIME_BY_EXT[ext] || 'image/jpeg';
    const downloadName = sanitizeDownloadFilename(req.query.name, ext);

    res.setHeader('Content-Type', mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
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
    console.log(`Aperture server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Aperture server:', err);
  process.exit(1);
});
