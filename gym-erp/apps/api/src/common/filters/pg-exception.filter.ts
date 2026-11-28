import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@gym-erp/database';
import { Response } from 'express';
import {
  resolveRequestId,
  sanitizeLogText,
  type RequestWithContext,
} from '../logging/request-context';

interface ErrorMapping {
  status: number;
  error: string;
  message: string;
  code: string;
}

const PG_CODE_MAP: Record<string, ErrorMapping> = {
  '23505': {
    status: HttpStatus.CONFLICT,
    error: 'Conflict',
    message: 'Duplicate record conflicts with an existing unique resource.',
    code: '23505',
  },
  '23503': {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    error: 'Unprocessable Entity',
    message: 'Referenced record does not exist or belongs to a different tenant scope.',
    code: '23503',
  },
  '23502': {
    status: HttpStatus.BAD_REQUEST,
    error: 'Bad Request',
    message: 'A required field is missing.',
    code: '23502',
  },
  '23514': {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    error: 'Unprocessable Entity',
    message: 'Operation violates a database integrity or business rule check.',
    code: '23514',
  },
  '23P01': {
    status: HttpStatus.CONFLICT,
    error: 'Conflict',
    message: 'Operation conflicts with an existing overlapping range or exclusion rule.',
    code: '23P01',
  },
  '23001': {
    status: HttpStatus.FORBIDDEN,
    error: 'Forbidden',
    message: 'Immutable record or tenant key cannot be modified.',
    code: '23001',
  },
  '42501': {
    status: HttpStatus.FORBIDDEN,
    error: 'Forbidden',
    message: 'Operation denied by database security policy or privilege rules.',
    code: '42501',
  },
  '40P01': {
    status: HttpStatus.CONFLICT,
    error: 'Conflict',
    message: 'Concurrent transaction deadlock detected; please retry.',
    code: '40P01',
  },
  '55P03': {
    status: HttpStatus.CONFLICT,
    error: 'Conflict',
    message: 'Resource lock timeout exceeded; please retry.',
    code: '55P03',
  },
  P0001: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    error: 'Unprocessable Entity',
    message: 'Operation violates a database business rule check.',
    code: 'P0001',
  },
  P0002: {
    status: HttpStatus.NOT_FOUND,
    error: 'Not Found',
    message: 'Requested record was not found.',
    code: 'P0002',
  },
};

const PRISMA_CODE_TO_PG: Record<string, string> = {
  P2002: '23505',
  P2003: '23503',
  P2011: '23502',
  P2004: '23514',
};

@Catch()
export class PgExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(PgExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<RequestWithContext>();
    const requestId = request.requestId ?? resolveRequestId(request.headers['x-request-id']);
    if (!response.headersSent) {
      response.setHeader('x-request-id', requestId);
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const resBody = exception.getResponse();
      const payload =
        typeof resBody === 'string'
          ? { statusCode: status, message: resBody }
          : (resBody as Record<string, unknown>);

      response.status(status).json({
        ...payload,
        statusCode: status,
        requestId,
        path: request.path,
        timestamp: new Date().toISOString(),
      });
      return;
    }

    const bodyErr = exception as { status?: unknown; type?: unknown } | null;
    if (bodyErr && (bodyErr.status === 413 || bodyErr.type === 'entity.too.large')) {
      response.status(HttpStatus.PAYLOAD_TOO_LARGE).json({
        statusCode: HttpStatus.PAYLOAD_TOO_LARGE,
        error: 'Payload Too Large',
        message: 'Request body is too large.',
        requestId,
        path: request.path,
        timestamp: new Date().toISOString(),
      });
      return;
    }

    if (bodyErr && (bodyErr.status === 400 || bodyErr.type === 'entity.parse.failed')) {
      response.status(HttpStatus.BAD_REQUEST).json({
        statusCode: HttpStatus.BAD_REQUEST,
        error: 'Bad Request',
        message: 'Invalid JSON request body.',
        requestId,
        path: request.path,
        timestamp: new Date().toISOString(),
      });
      return;
    }

    const pgMapping = this.resolvePgMapping(exception);
    if (pgMapping) {
      response.status(pgMapping.status).json({
        statusCode: pgMapping.status,
        error: pgMapping.error,
        message: pgMapping.message,
        code: pgMapping.code,
        requestId,
        path: request.path,
        timestamp: new Date().toISOString(),
      });
      return;
    }

    if (exception instanceof Prisma.PrismaClientValidationError) {
      response.status(HttpStatus.BAD_REQUEST).json({
        statusCode: HttpStatus.BAD_REQUEST,
        error: 'Bad Request',
        message: 'Invalid request payload or query parameters.',
        code: 'VALIDATION_ERROR',
        requestId,
        path: request.path,
        timestamp: new Date().toISOString(),
      });
      return;
    }

    const safeMessage = sanitizeLogText(
      exception instanceof Error ? exception.stack ?? exception.message : String(exception),
    );
    this.logger.error(
      `Unhandled exception on ${request.method} ${request.path} [requestId=${requestId}]`,
      safeMessage,
    );

    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      error: 'Internal Server Error',
      message: 'An unexpected error occurred.',
      requestId,
      path: request.path,
      timestamp: new Date().toISOString(),
    });
  }

  private resolvePgMapping(exception: unknown): ErrorMapping | null {
    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2025') {
        return {
          status: HttpStatus.NOT_FOUND,
          error: 'Not Found',
          message: 'Requested record was not found.',
          code: 'P2025',
        };
      }

      if (exception.code === 'P2010') {
        const metaCode = typeof exception.meta?.code === 'string' ? exception.meta.code : undefined;
        if (metaCode) {
          return this.mapPgCode(
            metaCode,
            `${exception.message} ${JSON.stringify(exception.meta ?? {})}`,
          );
        }
      }

      const mappedPg = PRISMA_CODE_TO_PG[exception.code];
      if (mappedPg) {
        return this.mapPgCode(
          mappedPg,
          `${exception.message} ${JSON.stringify(exception.meta ?? {})}`,
        );
      }
    }

    if (exception instanceof Prisma.PrismaClientUnknownRequestError) {
      const codeMatch = exception.message.match(/PostgresError\s*\{\s*code:\s*"([0-9A-Z]{5})"/);
      if (codeMatch?.[1]) {
        return this.mapPgCode(codeMatch[1], exception.message);
      }
    }

    if (exception && typeof exception === 'object') {
      const maybeObj = exception as { code?: unknown; message?: unknown; meta?: { code?: unknown } };
      const rawCode =
        typeof maybeObj.code === 'string'
          ? maybeObj.code
          : typeof maybeObj.meta?.code === 'string'
            ? maybeObj.meta.code
            : undefined;

      if (rawCode) {
        const mapped = this.mapPgCode(
          rawCode,
          typeof maybeObj.message === 'string' ? maybeObj.message : '',
        );
        if (mapped) return mapped;
      }
    }

    return null;
  }

  private mapPgCode(code: string, rawMessage: string): ErrorMapping | null {
    const lowerMessage = rawMessage.toLowerCase();
    if (code === '23505' && lowerMessage.includes('attendance')) {
      return {
        status: HttpStatus.CONFLICT,
        error: 'Conflict',
        message: 'Member is already checked in.',
        code: '23505',
      };
    }
    if (
      code === '23505' &&
      (lowerMessage.includes('trainer_assignment') ||
        lowerMessage.includes('trainerassignment') ||
        lowerMessage.includes('uq_trainer_assignment_active'))
    ) {
      return {
        status: HttpStatus.CONFLICT,
        error: 'Conflict',
        message: 'This member is already actively assigned to this trainer.',
        code: '23505',
      };
    }
    if (code === '23505' && lowerMessage.includes('branches')) {
      return {
        status: HttpStatus.CONFLICT,
        error: 'Conflict',
        message: 'A branch with this name or URL slug already exists.',
        code: '23505',
      };
    }
    if (
      code === '23505' &&
      (lowerMessage.includes('trainer_certifications') ||
        lowerMessage.includes('trainercertification') ||
        (lowerMessage.includes('certificationname') && lowerMessage.includes('issuedat')))
    ) {
      return {
        status: HttpStatus.CONFLICT,
        error: 'Conflict',
        message: 'This certification with the same issue date already exists for this trainer.',
        code: '23505',
      };
    }
    if (code === '23514' && lowerMessage.includes('chk_cert_dates')) {
      return {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        error: 'Unprocessable Entity',
        message: 'Certification expiry date must be after the issue date.',
        code: '23514',
      };
    }
    if (code === '23514' && lowerMessage.includes('payment exceeds invoice total')) {
      return {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        error: 'Unprocessable Entity',
        message: 'Payment amount exceeds the remaining invoice balance.',
        code: '23514',
      };
    }
    if (code === '23514' && lowerMessage.includes('is below amount already paid')) {
      return {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        error: 'Unprocessable Entity',
        message: 'Cannot lower invoice total below what has already been paid.',
        code: '23514',
      };
    }
    if (code === '23514' && lowerMessage.includes('cannot cancel invoice with active payments')) {
      return {
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        error: 'Unprocessable Entity',
        message: 'This invoice has payments. Refund them first.',
        code: '23514',
      };
    }
    if (code === '23001' && rawMessage.includes('violates RESTRICT setting of foreign key constraint')) {
      return {
        status: HttpStatus.CONFLICT,
        error: 'Conflict',
        message: 'Cannot modify or delete record because dependent records reference it.',
        code: '23001',
      };
    }
    if (code === '23P01' && rawMessage.includes('subscription_freezes_no_overlap')) {
      return {
        status: HttpStatus.CONFLICT,
        error: 'Conflict',
        message: 'Selected freeze dates overlap an existing freeze window.',
        code: '23P01',
      };
    }
    if (code === 'P0001' && rawMessage.toLowerCase().includes('immutable')) {
      return {
        status: HttpStatus.FORBIDDEN,
        error: 'Forbidden',
        message: 'Immutable record or parent reference cannot be modified.',
        code: 'P0001',
      };
    }
    if (code === 'P0001') {
      const pgMsg = rawMessage.match(/message:\s*"([^"]+)"/)?.[1];
      if (
        pgMsg &&
        (pgMsg.includes('Cumulative freeze days') ||
          pgMsg.includes('Freeze startDate') ||
          pgMsg.includes('Freeze endDate') ||
          pgMsg.includes('Cannot modify subscription dates'))
      ) {
        return {
          status: HttpStatus.UNPROCESSABLE_ENTITY,
          error: 'Unprocessable Entity',
          message: pgMsg,
          code: 'P0001',
        };
      }
    }
    return PG_CODE_MAP[code] ?? null;
  }
}

