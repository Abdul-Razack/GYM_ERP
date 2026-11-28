import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export interface RequestContextStore {
  requestId: string;
  userId?: string;
  gymId?: string;
  startedAtMs?: number;
  interceptorLogged?: boolean;
}

export interface RequestWithContext extends Request {
  requestId?: string;
  user?: { id?: string };
  tenant?: { gymId?: string };
}

export const requestContextStorage = new AsyncLocalStorage<RequestContextStore>();

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function resolveRequestId(rawHeader?: string | string[]): string {
  const candidate = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  if (typeof candidate === 'string') {
    const trimmed = candidate.trim();
    if (UUID_REGEX.test(trimmed)) {
      return trimmed.toLowerCase();
    }
  }
  return randomUUID();
}

export function getActiveRequestId(): string | undefined {
  return requestContextStorage.getStore()?.requestId;
}

export function setRequestContextActor(actor: { userId?: string; gymId?: string }): void {
  const store = requestContextStorage.getStore();
  if (!store) return;
  if (actor.userId) store.userId = actor.userId;
  if (actor.gymId) store.gymId = actor.gymId;
}

export function sanitizeLogText(raw: string): string {
  return raw
    .replace(/(authorization\s*[:=]\s*["']?)bearer\s+[A-Za-z0-9._-]+/gi, '$1[redacted-bearer]')
    .replace(/bearer\s+[A-Za-z0-9._-]+/gi, '[redacted-bearer]')
    .replace(/postgres(?:ql)?:\/\/[^\s"'`]+/gi, '[redacted-db-url]')
    .replace(/(?<![a-z0-9_])(?:sk|napi|whsec)_[A-Za-z0-9_-]{8,}/gi, '[redacted-secret]')
    .replace(/((?:webhookSecret|encryptedConfig|x-webhook-signature|apiKey|password)\s*[:=]\s*["']?)[^\s"',}]+/gi, '$1[redacted]');
}

export function requestContextMiddleware(
  req: RequestWithContext,
  res: Response,
  next: NextFunction,
): void {
  const requestId = resolveRequestId(req.headers['x-request-id']);
  req.requestId = requestId;
  res.setHeader('x-request-id', requestId);

  const startedAtMs = Date.now();
  const store: RequestContextStore = {
    requestId,
    startedAtMs,
    interceptorLogged: false,
  };

  requestContextStorage.run(store, () => {
    res.on('finish', () => {
      if (store.interceptorLogged) return;
      const durationMs = Math.max(0, Date.now() - startedAtMs);
      const userId = store.userId ?? req.user?.id ?? null;
      const gymId = store.gymId ?? req.tenant?.gymId ?? null;
      emitAccessLog({
        requestId,
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs,
        gymId,
        userId,
      });
    });

    next();
  });
}

export function formatAccessLogPayload(entry: {
  requestId: string;
  method: string;
  path: string;
  status: number;
  durationMs: number;
  gymId: string | null;
  userId: string | null;
}): Record<string, string | number | null> {
  return {
    timestamp: new Date().toISOString(),
    level: entry.status >= 500 ? 'error' : entry.status >= 400 ? 'warn' : 'info',
    context: 'HTTP',
    requestId: entry.requestId,
    method: entry.method,
    path: sanitizeLogText(entry.path),
    status: entry.status,
    durationMs: entry.durationMs,
    gymId: entry.gymId,
    userId: entry.userId,
  };
}

let structuredAccessWriter: ((line: string) => void) | null = null;

export function setAccessLogWriter(writer: ((line: string) => void) | null): void {
  structuredAccessWriter = writer;
}

export function emitAccessLog(entry: {
  requestId: string;
  method: string;
  path: string;
  status: number;
  durationMs: number;
  gymId: string | null;
  userId: string | null;
}): void {
  const payload = formatAccessLogPayload(entry);
  const line =
    process.env.NODE_ENV === 'production' || structuredAccessWriter
      ? JSON.stringify(payload)
      : `[HTTP] requestId=${payload.requestId} ${payload.method} ${payload.path} status=${payload.status} durationMs=${payload.durationMs} gymId=${payload.gymId ?? '-'} userId=${payload.userId ?? '-'}`;

  if (structuredAccessWriter) {
    structuredAccessWriter(line);
    return;
  }
  if ((process.env.NODE_ENV || '').toLowerCase() === 'test') {
    return;
  }
  process.stdout.write(`${line}\n`);
}
