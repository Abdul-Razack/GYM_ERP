import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import type { Response } from 'express';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import {
  emitAccessLog,
  requestContextStorage,
  resolveRequestId,
  setRequestContextActor,
  type RequestWithContext,
} from './request-context';

@Injectable()
export class RequestLoggingInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const http = context.switchToHttp();
    const req = http.getRequest<RequestWithContext>();
    const res = http.getResponse<Response>();

    const requestId = req.requestId ?? resolveRequestId(req.headers['x-request-id']);
    req.requestId = requestId;
    if (!res.headersSent) {
      res.setHeader('x-request-id', requestId);
    }

    const store = requestContextStorage.getStore();
    const startMs = store?.startedAtMs ?? Date.now();
    if (store) {
      store.interceptorLogged = true;
    }
    setRequestContextActor({
      userId: req.user?.id,
      gymId: req.tenant?.gymId,
    });

    const logOutcome = (statusCode?: number) => {
      const durationMs = Math.max(0, Date.now() - startMs);
      emitAccessLog({
        requestId,
        method: req.method,
        path: req.path,
        status: statusCode ?? res.statusCode,
        durationMs,
        gymId: req.tenant?.gymId ?? store?.gymId ?? null,
        userId: req.user?.id ?? store?.userId ?? null,
      });
    };

    return next.handle().pipe(
      tap({
        next: () => {
          logOutcome(res.statusCode);
        },
        error: () => {
          // Wait until exception filter writes status code on finish
          res.once('finish', () => logOutcome(res.statusCode));
        },
      }),
    );
  }
}

