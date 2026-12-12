const SECRET_PATTERNS: RegExp[] = [
  /postgresql:\/\/[^@\s]+@[^\s"']+/gi,
  /postgres:\/\/[^@\s]+@[^\s"']+/gi,
  /rediss?:\/\/[^@\s]+@[^\s"']+/gi,
  /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi,
  /AIza[0-9A-Za-z\-_]{20,}/g,
  /sk-[A-Za-z0-9\-_]{16,}/g,
  /rzp_(test|live)_[A-Za-z0-9]{10,}/g,
  /re_[A-Za-z0-9_]{12,}/g,
  /EAAG?[A-Za-z0-9]{20,}/g,
];

const SENSITIVE_FIELD_RE = /(password|token|secret|otp|authorization|apiKey|signature|cookie|salt)/i;

export function redactSensitiveText(input: unknown, maxLen = 300): string {
  let out = String(input ?? '');
  for (const pat of SECRET_PATTERNS) {
    out = out.replace(pat, '[REDACTED]');
  }
  return out.replace(/[\r\n]+/g, ' ').trim().slice(0, maxLen);
}

export function redactSensitiveObject(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[TRUNCATED]';
  if (typeof value === 'string') return redactSensitiveText(value, 240);
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => redactSensitiveObject(v, depth + 1));
  if (value && typeof value === 'object') {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      clean[k] = SENSITIVE_FIELD_RE.test(k) ? '[REDACTED]' : redactSensitiveObject(v, depth + 1);
    }
    return clean;
  }
  return value;
}

export function resolveJwtSecret(): string {
  const secret = process.env.JWT_SECRET?.trim() || '';
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('JWT_SECRET must be configured in production');
    }
    return 'shopgen-dev-secret';
  }
  return secret;
}

export function resolveOAuthStateSecret(): string {
  const secret =
    process.env.OAUTH_STATE_SECRET?.trim() ||
    process.env.JWT_SECRET?.trim() ||
    '';
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('OAUTH_STATE_SECRET or JWT_SECRET must be configured in production');
    }
    return 'shopgen-ads-oauth-dev-secret';
  }
  return secret;
}
