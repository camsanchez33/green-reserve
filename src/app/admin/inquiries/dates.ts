// Inquiries and Pipeline: dates in Eastern and the small words around them. Pure (no React), so the list's row
// building (pipeline.ts) and its test can use them; shared.tsx re-exports them for the pages.
const TZ = 'America/New_York';
const ymd = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: TZ });
export const dayLabel = (iso: string) => new Date(iso).toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric' });
export const dateLabel = (iso: string) => new Date(iso).toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric' });
export const whenLabel = (iso: string) => new Date(iso).toLocaleString('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).replace(/, (\d)/, ' · $1');
export const stamp = (iso: string) => new Date(iso).toLocaleString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
/** "Today", "Tomorrow" or "Nov 20", by the Eastern calendar. */
export function dueLabel(iso: string, now = new Date()): string {
  const d = ymd(new Date(iso)), today = ymd(now), tomorrow = ymd(new Date(now.getTime() + 86_400_000));
  if (d < today) return `${dayLabel(iso)}, overdue`;
  return d === today ? 'Today' : d === tomorrow ? 'Tomorrow' : dayLabel(iso);
}
/** A date input's value → noon Eastern that day, as ISO (a date, never a time that slides across midnight). */
export const dateInputToIso = (v: string) => (v ? new Date(`${v}T12:00:00-05:00`).toISOString() : '');
export const todayInput = (plusDays = 0) => ymd(new Date(Date.now() + plusDays * 86_400_000));
/** "in 2 days, 21 hours" / "in 40 minutes" / "started 5 minutes ago". */
export function countdown(iso: string, now = Date.now()): string {
  const ms = new Date(iso).getTime() - now;
  const m = Math.round(Math.abs(ms) / 60_000);
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  const parts = d ? [`${d} day${d === 1 ? '' : 's'}`, h ? `${h} hour${h === 1 ? '' : 's'}` : ''] : h ? [`${h} hour${h === 1 ? '' : 's'}`, mm ? `${mm} min` : ''] : [`${mm} minute${mm === 1 ? '' : 's'}`];
  const t = parts.filter(Boolean).join(', ');
  return ms >= 0 ? `in ${t}` : `started ${t} ago`;
}
export const directionLabel = (d: string, past = false) => (d === 'they_call' ? (past ? 'They called us' : 'They call us') : past ? 'We called' : 'We call them');
