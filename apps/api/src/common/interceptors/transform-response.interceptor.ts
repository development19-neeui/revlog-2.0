import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import type { ApiSuccessEnvelope } from '@revlog/shared-types';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

interface PaginatedPayload<T, M = Record<string, unknown>> {
  data: T;
  meta: M;
}

function isPaginatedPayload(value: unknown): value is PaginatedPayload<unknown> {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return 'data' in record && 'meta' in record && Object.keys(record).length === 2;
}

function isAlreadyWrappedEnvelope(value: unknown): value is ApiSuccessEnvelope<unknown> {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return record['success'] === true && 'data' in record;
}

@Injectable()
export class TransformResponseInterceptor<T>
  implements NestInterceptor<T, ApiSuccessEnvelope<unknown>>
{
  intercept(
    _context: ExecutionContext,
    next: CallHandler<T>,
  ): Observable<ApiSuccessEnvelope<unknown>> {
    return next.handle().pipe(
      map((payload) => {
        if (isAlreadyWrappedEnvelope(payload)) {
          return payload;
        }
        if (isPaginatedPayload(payload)) {
          return {
            success: true,
            data: payload.data,
            meta: payload.meta,
          };
        }
        return {
          success: true,
          data: payload,
        };
      }),
    );
  }
}
