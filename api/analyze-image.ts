import { verifyFirebaseUser } from './_lib/firebaseServer.js';
import {
  AnalyzeImageHttpError,
  analyzeImagePayload,
} from './_lib/imageVision.js';

const MAX_RAW_REQUEST_BYTES = 3_500_000;

export interface AnalyzeImageHandlerDeps {
  verifyUser?: typeof verifyFirebaseUser;
  analyzePayload?: typeof analyzeImagePayload;
}

export async function handleAnalyzeImageRequest(
  request: Request,
  deps: AnalyzeImageHandlerDeps = {},
): Promise<Response> {
  const verifyUser = deps.verifyUser ?? verifyFirebaseUser;
  const analyzePayload = deps.analyzePayload ?? analyzeImagePayload;

  try {
    await verifyUser(request);
  } catch (err) {
    return Response.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Authentication required to analyze images.',
      },
      { status: 401 },
    );
  }

  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > MAX_RAW_REQUEST_BYTES) {
      return Response.json(
        { error: 'Image payload exceeds the maximum allowed size.' },
        { status: 413 },
      );
    }
  }

  let rawText = '';
  try {
    rawText = await request.text();
  } catch {
    return Response.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  if (rawText.length > MAX_RAW_REQUEST_BYTES) {
    return Response.json(
      { error: 'Image payload exceeds the maximum allowed size.' },
      { status: 413 },
    );
  }

  let body: unknown = null;
  if (rawText.trim()) {
    try {
      body = JSON.parse(rawText);
    } catch {
      return Response.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }
  }

  try {
    const result = await analyzePayload(body);
    return Response.json(result, { status: 200 });
  } catch (err) {
    if (err instanceof AnalyzeImageHttpError) {
      return Response.json({ error: err.message }, { status: err.status });
    }
    return Response.json({ error: 'Failed to analyze image.' }, { status: 500 });
  }
}

export async function POST(request: Request): Promise<Response> {
  return handleAnalyzeImageRequest(request);
}
