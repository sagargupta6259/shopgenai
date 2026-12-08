import { escapeCsvCell } from './csv.util';
import { decryptSecret, encryptSecret } from './crypto.util';
import { createCsrfOriginMiddleware, isOriginAllowed } from './origin-guard.util';

describe('Security Utilities (CSV, Encryption, Origin Guard)', () => {
  it('escapes formula injection prefixes and CSV special characters safely', () => {
    expect(escapeCsvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(escapeCsvCell('+123')).toBe("'+123");
    expect(escapeCsvCell('-50')).toBe("'-50");
    expect(escapeCsvCell('@IMPORTXML')).toBe("'@IMPORTXML");
    expect(escapeCsvCell('\tcmd')).toBe("'\tcmd");
    expect(escapeCsvCell('=CMD|"/C calc"!A0')).toBe(`"'=CMD|""/C calc""!A0"`);
    expect(escapeCsvCell('Shirt, Blue')).toBe('"Shirt, Blue"');
    expect(escapeCsvCell(null)).toBe('');
  });

  it('encrypts and decrypts secrets round-trip and enforces key in production', () => {
    const prevEnv = process.env.NODE_ENV;
    const prevKey = process.env.TOKEN_ENCRYPTION_KEY;
    try {
      process.env.TOKEN_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
      const cipher = encryptSecret('super-secret-meta-token');
      expect(cipher).not.toContain('super-secret-meta-token');
      expect(decryptSecret(cipher)).toBe('super-secret-meta-token');

      process.env.NODE_ENV = 'production';
      delete process.env.TOKEN_ENCRYPTION_KEY;
      expect(() => encryptSecret('test')).toThrow('TOKEN_ENCRYPTION_KEY must be configured in production');
    } finally {
      if (prevEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevEnv;
      if (prevKey === undefined) delete process.env.TOKEN_ENCRYPTION_KEY;
      else process.env.TOKEN_ENCRYPTION_KEY = prevKey;
    }
  });

  it('allows configured/local origins and blocks disallowed cross-site POSTs except signed webhooks', () => {
    expect(isOriginAllowed('http://localhost:3000')).toBe(true);
    expect(isOriginAllowed('https://evil.attacker.example')).toBe(false);

    const mw = createCsrfOriginMiddleware();
    const next = jest.fn();
    const res = {
      statusCode: 200,
      body: null as any,
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(payload: any) {
        this.body = payload;
        return this;
      },
    };

    mw({ method: 'POST', originalUrl: '/api/sales', headers: { origin: 'https://evil.example' } }, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);

    mw({ method: 'POST', originalUrl: '/api/webhooks/whatsapp', headers: { origin: 'https://evil.example' } }, res, next);
    expect(next).toHaveBeenCalledTimes(1);
  });
});
