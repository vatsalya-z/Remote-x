import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { redactSecrets } from '../logging/redacted-logger';

/**
 * Global exception filter returning RFC 9457 Problem Details JSON without exposing
 * internal stack traces, credentials, or infrastructure details.
 */
@Catch()
export class GlobalHttpExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const status =
      exception instanceof HttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;

    let detail = 'An internal server error occurred.';
    let title = 'Internal Server Error';

    if (exception instanceof HttpException) {
      const res = exception.getResponse();
      title = exception.name;
      if (typeof res === 'string') {
        detail = res;
      } else if (typeof res === 'object' && res !== null && 'message' in res) {
        const msg = (res as { message?: unknown }).message;
        detail = Array.isArray(msg) ? msg.join('; ') : String(msg ?? detail);
      }
    }

    response.status(status).json({
      type: `https://docs.remotex.io/errors/${status}`,
      title,
      status,
      detail: redactSecrets(detail),
      instance: request.url,
      timestamp: new Date().toISOString(),
    });
  }
}
