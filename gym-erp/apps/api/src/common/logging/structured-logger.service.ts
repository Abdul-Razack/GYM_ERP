import { ConsoleLogger, Injectable, LoggerService } from '@nestjs/common';
import { requestContextStorage, sanitizeLogText } from './request-context';

export interface StructuredLoggerOptions {
  jsonMode?: boolean;
  writer?: (line: string, isError: boolean) => void;
}

@Injectable()
export class StructuredLogger extends ConsoleLogger implements LoggerService {
  private readonly jsonMode: boolean;
  private readonly writer?: (line: string, isError: boolean) => void;

  constructor(options?: StructuredLoggerOptions) {
    super();
    this.jsonMode =
      options?.jsonMode ??
      (process.env.NODE_ENV || '').trim().toLowerCase() === 'production';
    this.writer = options?.writer;
  }

  override log(message: unknown, context?: string): void {
    this.write('info', message, context);
  }

  override warn(message: unknown, context?: string): void {
    this.write('warn', message, context);
  }

  override error(message: unknown, trace?: string, context?: string): void {
    this.write('error', message, context, trace);
  }

  override debug(message: unknown, context?: string): void {
    if (this.jsonMode) return;
    this.write('debug', message, context);
  }

  override verbose(message: unknown, context?: string): void {
    if (this.jsonMode) return;
    this.write('verbose', message, context);
  }

  private write(level: string, message: unknown, context?: string, trace?: string): void {
    const store = requestContextStorage.getStore();
    const safeMsg = sanitizeLogText(
      typeof message === 'string'
        ? message
        : message instanceof Error
          ? message.message
          : JSON.stringify(message),
    );
    const safeTrace = trace ? sanitizeLogText(trace) : undefined;

    if (this.jsonMode) {
      const payload = {
        timestamp: new Date().toISOString(),
        level,
        context: context ?? this.context ?? 'App',
        requestId: store?.requestId ?? null,
        gymId: store?.gymId ?? null,
        userId: store?.userId ?? null,
        message: safeMsg,
        ...(safeTrace ? { trace: safeTrace } : {}),
      };
      const line = JSON.stringify(payload);
      if (this.writer) {
        this.writer(line, level === 'error');
        return;
      }
      const stream = level === 'error' ? process.stderr : process.stdout;
      stream.write(`${line}\n`);
      return;
    }

    const reqPrefix = store?.requestId ? `[req:${store.requestId}] ` : '';
    const line = `${reqPrefix}${safeMsg}`;
    if (this.writer) {
      this.writer(line, level === 'error');
      return;
    }

    if (level === 'error') {
      super.error(line, safeTrace, context);
    } else if (level === 'warn') {
      super.warn(line, context);
    } else if (level === 'debug') {
      super.debug(line, context);
    } else if (level === 'verbose') {
      super.verbose(line, context);
    } else {
      super.log(line, context);
    }
  }
}

