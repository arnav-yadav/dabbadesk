// Date helpers. All service dates are plain YYYY-MM-DD strings in India time.

export const TZ = 'Asia/Kolkata';

export function todayIST(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = type => parts.find(p => p.type === type).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(d.valueOf()) && d.toISOString().slice(0, 10) === value;
}

export function addDays(date, days) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function weekday(date) {
  return new Date(`${date}T12:00:00Z`).getUTCDay(); // 0 = Sunday
}

// Next occurrence of a weekday strictly after `from` (today counts only if allowToday).
export function nextWeekday(from, targetDow, allowToday = false) {
  for (let i = allowToday ? 0 : 1; i <= 7; i++) {
    const d = addDays(from, i);
    if (weekday(d) === targetDow) return d;
  }
  return null;
}

export function dateRange(start, end) {
  const out = [];
  for (let d = start; d <= end && out.length < 62; d = addDays(d, 1)) out.push(d);
  return out;
}

export function monthDays(month) {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: last }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}
