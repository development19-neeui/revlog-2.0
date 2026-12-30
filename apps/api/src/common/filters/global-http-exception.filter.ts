import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { ApiErrorEnvelope, BulkImportErrorDto } from '@revlog/shared-types';
import type { Request, Response } from 'express';

@Catch()
export class GlobalHttpExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | string[] = 'Internal server error';
    let code: string | undefined;
    let meta: Record<string, unknown> | undefined;
    let errors: BulkImportErrorDto[] | undefined;

    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const resBody = exception.getResponse();

      if (typeof resBody === 'string') {
        message = resBody;
      } else if (typeof resBody === 'object' && resBody !== null) {
        const record = resBody as Record<string, unknown>;
        if (typeof record['message'] === 'string' || Array.isArray(record['message'])) {
          message = record['message'] as string | string[];
        }
        if (typeof record['error'] === 'string') {
          code = record['error'];
        }
        if (typeof record['meta'] === 'object' && record['meta'] !== null) {
          meta = record['meta'] as Record<string, unknown>;
        }
        if (Array.isArray(record['errors'])) {
          errors = record['errors'] as BulkImportErrorDto[];
        }
      }
    }

    const errorPayload: ApiErrorEnvelope = {
      success: false,
      ...(errors ? { message, errors } : {}),
      error: {
        statusCode,
        message,
        ...(code ? { code } : {}),
        ...(meta ? { meta } : {}),
        ...(errors ? { errors } : {}),
        timestamp: new Date().toISOString(),
        path: request.url,
      },
    };

    response.status(statusCode).json(errorPayload);
  }
}
