import { ArgumentsHost, BadRequestException, HttpStatus } from '@nestjs/common';
import { escapeCsvCell } from './csv.util';
import { decryptSecret, encryptSecret } from './crypto.util';
import { GlobalExceptionFilter } from './global-exception.filter';
import { createCsrfOriginMiddleware, isOriginAllowed } from './origin-guard.util';
import { redactSensitiveText, resolveJwtSecret } from './secret-redact.util';
import { StorageService } from '../storage/storage.module';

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

  it('redacts credentials in error messages, masks internal 500s, and rejects spoofed file signatures', () => {
    const clean = redactSensitiveText(
      'Failed connecting to postgresql://user:pass@db.local:5432/prod with key AIzaSyAbcdefghijklmnopqrstuvwx',
    );
    expect(clean).not.toContain('pass@db.local');
    expect(clean).not.toContain('AIzaSy');

    const prevEnv = process.env.NODE_ENV;
    const prevJwt = process.env.JWT_SECRET;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.JWT_SECRET;
      expect(() => resolveJwtSecret()).toThrow('JWT_SECRET must be configured in production');
    } finally {
      if (prevEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevEnv;
      if (prevJwt === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = prevJwt;
    }

    const filter = new GlobalExceptionFilter();
    const json = jest.fn();
    const status = jest.fn().mockReturnValue({ json });
    const host = {
      getType: () => 'http',
      switchToHttp: () => ({
        getResponse: () => ({ status }),
        getRequest: () => ({ method: 'GET', url: '/api/test', originalUrl: '/api/test' }),
      }),
    } as unknown as ArgumentsHost;
    filter.catch(new Error('postgresql://dbuser:topsecret@localhost:5432/shopgen_ai crashed'), host);
    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(JSON.stringify(json.mock.calls[0][0])).not.toContain('topsecret');

    const storage = new StorageService({} as any);
    expect(() => storage.validateFileSignature('.pdf', Buffer.from('<script>alert(1)</script>'))).toThrow(
      BadRequestException,
    );
    expect(() => storage.validateFileSignature('.png', Buffer.from('not-a-png'))).toThrow(
      BadRequestException,
    );
    expect(() =>
      storage.validateFileSignature('.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    ).not.toThrow();
  });
});
