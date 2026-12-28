// Dates are written the way the server keeps them: "2026-03-05" or
// "2026-03-05T15:00", always the user's own wall-clock time.
const pad = (n: number) => String(n).padStart(2, "0");

export const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const localNow = (d = new Date()) => `${dayOf(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const today = () => dayOf(new Date());

export function fromDay(day: string): Date {
  const [y, m, d] = day.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d, 12);
}

export function addDays(day: string, n: number): string {
  const d = fromDay(day);
  d.setDate(d.getDate() + n);
  return dayOf(d);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((fromDay(to).getTime() - fromDay(from).getTime()) / 86_400_000);
}

export function timeLabel(due: string): string {
  if (due.length === 10) return "";
  const [h, m] = due.slice(11).split(":").map(Number);
  return `${h % 12 || 12}${m ? `:${pad(m)}` : ""} ${h < 12 ? "AM" : "PM"}`;
}

export function whenLabel(due: string, now = today()): string {
  const day = due.slice(0, 10);
  const gap = daysBetween(now, day);
  const date =
    gap === 0
      ? "Today"
      : gap === 1
        ? "Tomorrow"
        : gap === -1
          ? "Yesterday"
          : fromDay(day).toLocaleDateString(undefined, {
              weekday: "short",
              month: "short",
              day: "numeric",
              ...(day.slice(0, 4) === now.slice(0, 4) ? {} : { year: "numeric" }),
            });
  const time = timeLabel(due);
  return time ? `${date}, ${time}` : date;
}

export function greeting(d = new Date()): string {
  const h = d.getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

// The week number the calendar standard uses (weeks start Monday).
export function isoWeek(day: string): { year: number; week: number } {
  const d = fromDay(day);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
  const first = new Date(d.getFullYear(), 0, 4, 12);
  const week = 1 + Math.round(((d.getTime() - first.getTime()) / 86_400_000 - 3 + ((first.getDay() + 6) % 7)) / 7);
  return { year: d.getFullYear(), week };
}

// The next time a date comes round, today included (29 February becomes the
// 28th in other years). One-off dates that have passed give null.
export function nextOccurrence(day: string, yearly: boolean, now = today()): string | null {
  if (!yearly) return day >= now ? day : null;
  const [, month, wanted] = day.split("-").map(Number);
  for (let year = Number(now.slice(0, 4)); ; year++) {
    const last = new Date(year, month, 0).getDate();
    const found = `${year}-${pad(month)}-${pad(Math.min(wanted, last))}`;
    if (found >= now) return found;
  }
}
