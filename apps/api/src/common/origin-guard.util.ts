/**
 * Shared origin allowlist and cross-site request origin check for cookie-authenticated endpoints.
 */
export function getAllowedOrigins(): string[] {
  const configured = (process.env.CORS_ORIGIN || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  return Array.from(
    new Set([
      ...configured,
      'http://localhost:3000',
      'https://shopgenai.sg6259151.workers.dev',
      'https://web-omega-gules-86.vercel.app',
    ]),
  );
}

export function isOriginAllowed(origin: string): boolean {
  if (getAllowedOrigins().includes(origin)) return true;
  if (process.env.NODE_ENV !== 'production') {
    if (
      /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/i.test(origin) ||
      /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)?\.(pinggy-free\.link|pinggy\.net|pinggy\.link|loca\.lt)$/i.test(
        origin,
      ) ||
      /^http:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$/.test(
        origin,
      )
    ) {
      return true;
    }
  }
  return false;
}

export function createCsrfOriginMiddleware() {
  return (req: any, res: any, next: () => void) => {
    const method = (req.method || 'GET').toUpperCase();
    const isStateChanging = !['GET', 'HEAD', 'OPTIONS'].includes(method);
    const isSignedWebhook = String(req.originalUrl || '').startsWith('/api/webhooks/');
    const origin = req.headers?.origin as string | undefined;
    if (isStateChanging && !isSignedWebhook && origin && !isOriginAllowed(origin)) {
      return res.status(403).json({
        statusCode: 403,
        message: 'Cross-site request origin rejected',
      });
    }
    return next();
  };
}
