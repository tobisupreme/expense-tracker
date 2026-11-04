import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import type { Request, Response } from 'express';
import { PinoLogger } from 'nestjs-pino';
import { diagnosticsOf } from './diag';

/**
 * Every error response:
 *  - carries `requestId`, which the web app shows as "Ref: …" so a customer can quote it;
 *  - puts a summary on that request's single log line (status, message, validation issues, and any
 *    safe diagnostics the code attached), so on-call can answer "what happened?" from one line;
 *  - for unexpected errors (5xx), also logs the full stack.
 */
@Catch()
export class DiagnosticExceptionFilter implements ExceptionFilter {
  constructor(private readonly log: PinoLogger) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request & { id?: string }>();
    const res = ctx.getResponse<Response>();

    const status = exception instanceof HttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
    const payload = exception instanceof HttpException ? exception.getResponse() : 'Internal server error';
    const body =
      typeof payload === 'string'
        ? { statusCode: status, message: payload }
        : { statusCode: status, ...(payload as object) };

    const message = (body as { message?: unknown }).message;
    this.log.assign({
      error: {
        status,
        // Validation arrays are summarised by `validation` from the diagnostics instead.
        message: Array.isArray(message) ? 'validation failed' : message,
        ...diagnosticsOf(exception),
      },
    });
    if (status >= 500) this.log.error({ err: exception }, 'unhandled error');

    if (res.headersSent) return;
    res.status(status).json({ ...body, requestId: req.id });
  }
}
