import { NextFunction, Request, Response } from 'express';
import * as zlib from 'zlib';

const COMPRESSIBLE_RE =
  /^(application\/json|text\/|application\/javascript|image\/svg\+xml)/i;

/**
 * Lightweight gzip compression middleware using Node's native zlib.
 * Skips SSE streams, already-encoded responses, and payloads under 1 KB.
 */
export function createCompressionMiddleware(minBytes = 1024) {
  return (req: Request, res: Response, next: NextFunction) => {
    const accept = String(req.headers['accept-encoding'] || '');
    if (
      !accept.includes('gzip') ||
      req.method === 'HEAD' ||
      String(req.originalUrl || '').includes('/stream')
    ) {
      return next();
    }

    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);
    const chunks: Buffer[] = [];
    let bypassed = false;

    const shouldBypass = () => {
      if (bypassed) return true;
      if (res.headersSent) return true;
      if (res.getHeader('Content-Encoding')) return true;
      const ctype = String(res.getHeader('Content-Type') || '');
      if (ctype.includes('text/event-stream')) return true;
      if (ctype && !COMPRESSIBLE_RE.test(ctype)) return true;
      return false;
    };

    (res as any).write = function (chunk: any, encoding?: any, cb?: any) {
      if (shouldBypass()) {
        bypassed = true;
        return origWrite(chunk, encoding, cb);
      }
      if (chunk) {
        chunks.push(
          Buffer.isBuffer(chunk)
            ? chunk
            : Buffer.from(chunk, typeof encoding === 'string' ? (encoding as BufferEncoding) : 'utf8'),
        );
      }
      if (typeof encoding === 'function') encoding();
      else if (typeof cb === 'function') cb();
      return true;
    };

    (res as any).end = function (chunk?: any, encoding?: any, cb?: any) {
      if (typeof chunk === 'function') {
        cb = chunk;
        chunk = undefined;
      } else if (typeof encoding === 'function') {
        cb = encoding;
        encoding = undefined;
      }

      if (shouldBypass()) {
        bypassed = true;
        return origEnd(chunk, encoding, cb);
      }

      if (chunk) {
        chunks.push(
          Buffer.isBuffer(chunk)
            ? chunk
            : Buffer.from(chunk, typeof encoding === 'string' ? (encoding as BufferEncoding) : 'utf8'),
        );
      }

      const combined = Buffer.concat(chunks);
      const ctype = String(res.getHeader('Content-Type') || '');
      if (combined.length < minBytes || (ctype && !COMPRESSIBLE_RE.test(ctype))) {
        return origEnd(combined, cb);
      }

      try {
        const compressed = zlib.gzipSync(combined, { level: 6 });
        res.removeHeader('Content-Length');
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        return origEnd(compressed, cb);
      } catch {
        return origEnd(combined, cb);
      }
    };

    return next();
  };
}
