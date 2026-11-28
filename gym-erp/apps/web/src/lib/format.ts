const IST_TIMEZONE = 'Asia/Kolkata';

function toValidDate(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Formats a UTC ISO timestamp as a calendar date in Asia/Kolkata (e.g. "26 Nov 2026").
 */
export function formatDate(value: string | Date | null | undefined): string {
  const date = toValidDate(value);
  if (!date) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

/**
 * Formats a UTC ISO timestamp as date + time in Asia/Kolkata (e.g. "26 Nov 2026, 7:30 pm").
 */
export function formatDateTime(value: string | Date | null | undefined): string {
  const date = toValidDate(value);
  if (!date) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

/**
 * Formats a UTC ISO timestamp as a clock time in Asia/Kolkata (e.g. "6:12 PM").
 */
export function formatTime(value: string | Date | null | undefined): string {
  const date = toValidDate(value);
  if (!date) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
    .format(date)
    .replace(/\b(am|pm)\b/gi, (match) => match.toUpperCase());
}

/**
 * Formats a stay duration in minutes into readable hours/minutes (e.g. "45 min", "1 hr 15 min").
 */
export function formatStayDuration(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || Number.isNaN(minutes)) return '—';
  const whole = Math.max(0, Math.round(minutes));
  if (whole < 60) return `${whole} min`;
  const hrs = Math.floor(whole / 60);
  const mins = whole % 60;
  const hrLabel = hrs === 1 ? '1 hr' : `${hrs} hrs`;
  return mins > 0 ? `${hrLabel} ${mins} min` : hrLabel;
}

/**
 * Computes elapsed whole minutes from an ISO timestamp until nowMs.
 */
export function getElapsedMinutesSince(value: string | null | undefined, nowMs = Date.now()): number {
  const date = toValidDate(value);
  if (!date) return 0;
  return Math.max(0, Math.floor((nowMs - date.getTime()) / 60_000));
}

/**
 * Converts a YYYY-MM-DD Asia/Kolkata calendar date range into UTC ISO boundaries.
 */
export function getIstDateRangeUtcIso(
  fromDate?: string | null,
  toDate?: string | null,
): { from?: string; to?: string } {
  const from =
    fromDate && /^\d{4}-\d{2}-\d{2}$/.test(fromDate)
      ? new Date(`${fromDate}T00:00:00.000+05:30`).toISOString()
      : undefined;
  const to =
    toDate && /^\d{4}-\d{2}-\d{2}$/.test(toDate)
      ? new Date(`${toDate}T23:59:59.999+05:30`).toISOString()
      : undefined;
  return { from, to };
}

/**
 * Formats currency amounts returned as number or decimal string from the API.
 */
export function formatMoney(
  amount: string | number | null | undefined,
  currency = 'INR',
): string {
  if (amount === null || amount === undefined || amount === '') return '—';
  const numeric = typeof amount === 'number' ? amount : Number(amount);
  if (Number.isNaN(numeric)) return '—';
  const normalizedCurrency = currency.trim().toUpperCase() || 'INR';
  try {
    return new Intl.NumberFormat(normalizedCurrency === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency: normalizedCurrency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(numeric);
  } catch {
    return `${normalizedCurrency} ${numeric.toFixed(2)}`;
  }
}

/**
 * Formats phone strings safely for UI tables and detail cards.
 */
export function formatPhone(phone: string | null | undefined): string {
  const trimmed = phone?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : '—';
}

/**
 * Extracts a YYYY-MM-DD value suitable for <input type="date"> from an ISO date string.
 */
export function toDateInputValue(value: string | null | undefined): string {
  if (!value) return '';
  const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : '';
}

/**
 * Returns today's calendar date (YYYY-MM-DD) in Asia/Kolkata.
 */
export function getTodayIstDateInput(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/**
 * Adds a whole number of calendar days to a YYYY-MM-DD date string.
 */
export function addDaysToDateInput(dateInput: string, days: number): string {
  const match = dateInput.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return '';
  const base = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const target = new Date(base + days * 86_400_000);
  return target.toISOString().slice(0, 10);
}

/**
 * Computes whole UTC calendar days between two ISO/YYYY-MM-DD dates.
 */
export function diffIsoDateDays(startValue: string | null | undefined, endValue: string | null | undefined): number {
  const startPart = toDateInputValue(startValue);
  const endPart = toDateInputValue(endValue);
  if (!startPart || !endPart) return 0;
  const startMs = Date.parse(`${startPart}T00:00:00.000Z`);
  const endMs = Date.parse(`${endPart}T00:00:00.000Z`);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return 0;
  return Math.round((endMs - startMs) / 86_400_000);
}

/**
 * Formats remaining days from today (Asia/Kolkata) until an end date.
 */
export function formatDaysLeft(endValue: string | null | undefined): string | null {
  const endPart = toDateInputValue(endValue);
  if (!endPart) return null;
  const remaining = diffIsoDateDays(getTodayIstDateInput(), endPart);
  if (remaining > 1) return `${remaining} days left`;
  if (remaining === 1) return '1 day left';
  if (remaining === 0) return 'Ends today';
  return 'Ended';
}

/**
 * Computes two-letter uppercase initials for placeholder avatars.
 */
export function getInitials(firstName?: string | null, lastName?: string | null): string {
  const a = firstName?.trim().charAt(0) ?? '';
  const b = lastName?.trim().charAt(0) ?? '';
  const combined = `${a}${b}`.toUpperCase();
  return combined || 'M';
}

export type CertificationStatusVariant = 'success' | 'warning' | 'danger' | 'neutral';

/**
 * Classifies a trainer certification expiry date relative to today's calendar date in Asia/Kolkata.
 */
export function getCertificationStatusBadge(expiresAt?: string | null): {
  label: string;
  variant: CertificationStatusVariant;
} {
  const expiryYmd = toDateInputValue(expiresAt);
  if (!expiryYmd) {
    return { label: 'No expiry', variant: 'neutral' };
  }
  const daysLeft = diffIsoDateDays(getTodayIstDateInput(), expiryYmd);
  if (daysLeft < 0) {
    return { label: 'Expired', variant: 'danger' };
  }
  if (daysLeft === 0) {
    return { label: 'Expires today', variant: 'warning' };
  }
  if (daysLeft === 1) {
    return { label: 'Expires in 1 day', variant: 'warning' };
  }
  if (daysLeft <= 30) {
    return { label: `Expires in ${daysLeft} days`, variant: 'warning' };
  }
  return { label: 'Valid', variant: 'success' };
}

/**
 * Returns the first day of the current Asia/Kolkata month and today's date (YYYY-MM-DD).
 */
export function getIstCurrentMonthRangeInputs(): { from: string; to: string } {
  const today = getTodayIstDateInput();
  return {
    from: `${today.slice(0, 8)}01`,
    to: today,
  };
}

/**
 * Formats a timestamp as YYYY-MM-DDTHH:mm in Asia/Kolkata for <input type="datetime-local">.
 */
export function toIstDateTimeLocalInput(value?: string | Date | null): string {
  const date = value ? toValidDate(value) : new Date();
  if (!date) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  const rawHour = pick('hour');
  const hour = rawHour === '24' ? '00' : rawHour;
  return `${pick('year')}-${pick('month')}-${pick('day')}T${hour}:${pick('minute')}`;
}

/**
 * Converts an Asia/Kolkata YYYY-MM-DDTHH:mm input into a UTC ISO string.
 */
export function fromIstDateTimeLocalInput(localValue: string): string | undefined {
  const trimmed = localValue.trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) return undefined;
  const parsed = new Date(`${trimmed}:00.000+05:30`);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
}

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  CASH: 'Cash',
  UPI: 'UPI',
  CARD: 'Card',
  BANK_TRANSFER: 'Bank transfer',
  MANUAL: 'Manual',
};

export function formatPaymentMethodLabel(method: string | null | undefined): string {
  if (!method) return '—';
  const key = method.trim().toUpperCase();
  return PAYMENT_METHOD_LABELS[key] ?? method;
}


