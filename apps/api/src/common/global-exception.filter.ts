import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { redactSensitiveObject, redactSensitiveText } from './secret-redact.util';

/**
 * Global catch-all exception filter guaranteeing structured error JSON responses
 * without leaking stack traces, connection strings, tokens, or internal paths.
 */
@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    if (host.getType() !== 'http') {
      return;
    }

    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      const obj =
        body && typeof body === 'object'
          ? (redactSensitiveObject(body) as Record<string, any>)
          : {};
      const message =
        typeof body === 'string'
          ? redactSensitiveText(body, 400)
          : obj.message || redactSensitiveText(exception.message, 400);

      if (status >= 500) {
        this.logger.warn(
          JSON.stringify({
            event: 'http_service_unavailable',
            status,
            method: req.method,
            path: req.originalUrl || req.url,
            code: obj.code || null,
          }),
        );
      }

      return res.status(status).json({
        statusCode: status,
        ...obj,
        message,
        path: req.originalUrl || req.url,
        timestamp: new Date().toISOString(),
      });
    }

    const safeErr = redactSensitiveText(
      exception instanceof Error ? exception.message : String(exception),
      240,
    );
    this.logger.error(
      JSON.stringify({
        event: 'unhandled_http_exception',
        status: HttpStatus.INTERNAL_SERVER_ERROR,
        method: req.method,
        path: req.originalUrl || req.url,
        error: safeErr,
      }),
    );

    return res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      message: 'Internal server error. Please try again shortly.',
      path: req.originalUrl || req.url,
      timestamp: new Date().toISOString(),
    });
  }
}
