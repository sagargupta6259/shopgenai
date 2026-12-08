import { ArgumentsHost, HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaExceptionFilter } from './prisma-exception.filter';

describe('PrismaExceptionFilter', () => {
  function createHost() {
    const json = jest.fn();
    const status = jest.fn().mockReturnValue({ json });
    const res = { status };
    const req = { method: 'GET', url: '/api/sales' };
    const host = {
      switchToHttp: () => ({
        getResponse: () => res,
        getRequest: () => req,
      }),
    } as unknown as ArgumentsHost;
    return { host, status, json };
  }

  it('returns 503 without leaking credentials when database initialization fails', () => {
    const filter = new PrismaExceptionFilter();
    const { host, status, json } = createHost();
    const err = new Prisma.PrismaClientInitializationError(
      'Can\'t reach database server at `postgresql://secret_user:secret_pass@localhost:5432/shopgen_ai`',
      '6.5.0',
    );

    filter.catch(err, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    const body = json.mock.calls[0][0];
    expect(body.statusCode).toBe(503);
    expect(JSON.stringify(body)).not.toContain('secret_user');
    expect(JSON.stringify(body)).not.toContain('secret_pass');
  });

  it('maps P1001/P2024 connectivity errors to 503, P2002 to 409, and P2003 to 400', () => {
    const filter = new PrismaExceptionFilter();

    const poolHost = createHost();
    filter.catch(
      new Prisma.PrismaClientKnownRequestError('Pool timeout', {
        code: 'P2024',
        clientVersion: '6.5.0',
      }),
      poolHost.host,
    );
    expect(poolHost.status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);

    const uniqueHost = createHost();
    filter.catch(
      new Prisma.PrismaClientKnownRequestError('Unique constraint', {
        code: 'P2002',
        clientVersion: '6.5.0',
      }),
      uniqueHost.host,
    );
    expect(uniqueHost.status).toHaveBeenCalledWith(HttpStatus.CONFLICT);

    const fkHost = createHost();
    filter.catch(
      new Prisma.PrismaClientKnownRequestError('FK constraint', {
        code: 'P2003',
        clientVersion: '6.5.0',
      }),
      fkHost.host,
    );
    expect(fkHost.status).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
  });
});
