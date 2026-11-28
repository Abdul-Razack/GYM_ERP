const INTERNAL_WORD_PATTERN =
  /\b(neon|sanity|tenant|provider|rls|prisma|postgres(?:ql)?|sqlstate|uuid|cuid|x-gym-id|x-user-id|x-branch-id|auth_get_user_accessible_gyms|auth_lookup_user_by_id)\b/i;

export class ApiError extends Error {
  public readonly status: number;
  public readonly code?: string;
  public readonly field?: string;
  public readonly fieldErrors?: Record<string, string>;

  constructor(
    message: string,
    status: number,
    options?: {
      code?: string;
      field?: string;
      fieldErrors?: Record<string, string>;
    },
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = options?.code;
    this.field = options?.field;
    this.fieldErrors = options?.fieldErrors;
  }
}

function defaultMessageForStatus(status: number): string {
  switch (status) {
    case 400:
      return 'Please check your input and try again.';
    case 401:
      return 'Your session has expired. Please sign in again.';
    case 403:
      return 'You do not have permission to perform this action.';
    case 404:
      return 'The requested record could not be found.';
    case 409:
      return 'This value is already in use by another record.';
    case 422:
      return 'The submitted details cannot be processed right now.';
    case 429:
      return 'Too many requests. Please wait a moment and try again.';
    default:
      return status >= 500
        ? 'Something went wrong on the server. Please try again shortly.'
        : 'Unable to complete this request.';
  }
}

function sanitizeMessage(candidate: unknown): string | null {
  if (typeof candidate !== 'string') return null;
  const trimmed = candidate.trim();
  if (!trimmed || INTERNAL_WORD_PATTERN.test(trimmed)) return null;
  return trimmed;
}

function inferFieldName(message: string): string | null {
  const token = message.trim().split(/\s+/)[0];
  if (token && /^[a-z][A-Za-z0-9_]*$/.test(token)) {
    return token;
  }
  const lower = message.toLowerCase();
  if (lower.includes('phone')) return 'phone';
  if (lower.includes('email')) return 'email';
  if (lower.includes('member code') || lower.includes('membercode')) return 'memberCode';
  return null;
}

export function extractApiFieldErrors(payload: unknown): {
  field?: string;
  fieldErrors?: Record<string, string>;
} {
  if (!payload || typeof payload !== 'object') return {};

  const record = payload as {
    field?: unknown;
    errors?: unknown;
    message?: unknown;
  };

  const fieldErrors: Record<string, string> = {};

  if (record.errors && typeof record.errors === 'object' && !Array.isArray(record.errors)) {
    for (const [key, value] of Object.entries(record.errors as Record<string, unknown>)) {
      const msg = sanitizeMessage(value);
      if (msg) fieldErrors[key] = msg;
    }
  }

  const explicitField =
    typeof record.field === 'string' && record.field.trim().length > 0
      ? record.field.trim()
      : undefined;

  if (explicitField) {
    const clean = sanitizeMessage(record.message);
    if (clean) {
      fieldErrors[explicitField] = clean;
    }
  }

  if (Array.isArray(record.message)) {
    for (const entry of record.message) {
      const clean = sanitizeMessage(entry);
      if (!clean) continue;
      const inferred = inferFieldName(clean);
      if (inferred && !fieldErrors[inferred]) {
        fieldErrors[inferred] = clean;
      }
    }
  } else if (!explicitField && typeof record.message === 'string') {
    const clean = sanitizeMessage(record.message);
    if (clean) {
      const inferred = inferFieldName(clean);
      if (inferred && /already exists|must be|should not be empty/i.test(clean)) {
        fieldErrors[inferred] = clean;
      }
    }
  }

  return {
    field: explicitField ?? Object.keys(fieldErrors)[0],
    fieldErrors: Object.keys(fieldErrors).length > 0 ? fieldErrors : undefined,
  };
}

export function toFriendlyErrorMessage(status: number, rawMessage?: unknown): string {
  if (typeof rawMessage === 'string') {
    const clean = sanitizeMessage(rawMessage);
    if (clean) return clean;
  } else if (Array.isArray(rawMessage)) {
    const firstValid = rawMessage
      .map((entry) => sanitizeMessage(entry))
      .find((entry): entry is string => entry !== null);
    if (firstValid) return firstValid;
  }

  return defaultMessageForStatus(status);
}
