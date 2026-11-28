const IST_TIMEZONE = 'Asia/Kolkata';

export function getIstTodayDateString(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function getIstTodayBoundsUtc(now = new Date()): {
  dayStartUtc: Date;
  nextDayStartUtc: Date;
} {
  const todayIst = getIstTodayDateString(now);
  const dayStartUtc = new Date(`${todayIst}T00:00:00.000+05:30`);
  const nextDayStartUtc = new Date(dayStartUtc.getTime() + 86_400_000);
  return { dayStartUtc, nextDayStartUtc };
}

export function getIstCurrentMonthBoundsUtc(now = new Date()): {
  monthStartUtc: Date;
  nextMonthStartUtc: Date;
} {
  const todayIst = getIstTodayDateString(now);
  const [yearStr, monthStr] = todayIst.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextMonthPadded = String(nextMonth).padStart(2, '0');
  const monthStartUtc = new Date(`${yearStr}-${monthStr}-01T00:00:00.000+05:30`);
  const nextMonthStartUtc = new Date(`${nextYear}-${nextMonthPadded}-01T00:00:00.000+05:30`);
  return { monthStartUtc, nextMonthStartUtc };
}

