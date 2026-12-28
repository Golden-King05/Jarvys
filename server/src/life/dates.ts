// Dates are the user's own wall-clock time, written "2026-03-05" or
// "2026-03-05T15:00". The app sends what time it is there, so the server's
// time zone never comes into it.
import * as chrono from "chrono-node";

const pad = (n: number) => String(n).padStart(2, "0");

// "now" as sent by the app. Falls back to UTC if it's missing.
export function localNow(sent?: string): string {
  return sent && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(sent) ? sent : new Date().toISOString().slice(0, 16);
}

const asUtc = (local: string) => new Date(`${local.length === 10 ? `${local}T00:00` : local}:00Z`);
const toDay = (d: Date) => d.toISOString().slice(0, 10);

export function addDays(day: string, n: number): string {
  const d = asUtc(day.slice(0, 10));
  d.setUTCDate(d.getUTCDate() + n);
  return toDay(d);
}

function addMonths(day: string, n: number, wanted: number): string {
  const [y, m] = day.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return `${first.getUTCFullYear()}-${pad(first.getUTCMonth() + 1)}-${pad(Math.min(wanted, last))}`;
}

// The next time a repeating reminder is due, always after today.
export function nextDue(due: string, repeat: string, today: string): string {
  const time = due.slice(10);
  const wanted = Number(due.slice(8, 10));
  let day = due.slice(0, 10);
  let steps = 0;
  do {
    steps++;
    if (repeat === "daily") day = addDays(day, 1);
    else if (repeat === "weekly") day = addDays(day, 7);
    else if (repeat === "monthly") day = addMonths(due.slice(0, 10), steps, wanted);
    else day = addMonths(due.slice(0, 10), steps * 12, wanted);
  } while (day <= today && steps < 5000);
  return day + time;
}

const REPEATS: [RegExp, string][] = [
  [/\b(every ?day|daily|each day|every morning|every evening|every night)\b/i, "daily"],
  [/\b(every week|weekly|each week|every (?=(mon|tues|wednes|thurs|fri|satur|sun)day))/i, "weekly"],
  [/\b(every month|monthly|each month)\b/i, "monthly"],
  [/\b(every year|yearly|annually|each year)\b/i, "yearly"],
];

// Splits "call mom tomorrow at 3pm" into what to do and when.
export function readWhen(text: string, now: string): { title: string; due: string | null; repeat: string } {
  let rest = text;
  let repeat = "";
  for (const [pattern, name] of REPEATS) {
    if (pattern.test(rest)) {
      repeat = name;
      // "every Monday" keeps the day name for the date reader below.
      rest = rest.replace(pattern, " ");
      break;
    }
  }
  let due: string | null = null;
  // "on the 5th" means the next 5th there is.
  let ordinal: number | null = null;
  rest = rest.replace(/\b(?:on )?the (\d{1,2})(?:st|nd|rd|th)\b(?! of\b)(?! (?:floor|grade|street)\b)/i, (whole, n) => {
    if (Number(n) < 1 || Number(n) > 31) return whole;
    ordinal = Number(n);
    return " ";
  });
  const found = chrono.parse(rest, { instant: asUtc(now), timezone: 0 }, { forwardDate: true })[0];
  if (found) {
    const s = found.start;
    due = `${s.get("year")}-${pad(s.get("month")!)}-${pad(s.get("day")!)}`;
    const timed = s.isCertain("hour") || /\b(minutes?|mins?|hours?|hrs?)\b/i.test(found.text);
    if (timed) {
      let hour = s.get("hour")!;
      // "at 5" nearly always means the afternoon.
      if (hour >= 1 && hour <= 6 && s.isCertain("hour") && !s.isCertain("meridiem") && !/\d:\d|\bin\b/i.test(found.text)) {
        hour += 12;
        if (!s.isCertain("day") && !s.isCertain("weekday")) {
          const today = now.slice(0, 10);
          due = `${today}T${pad(hour)}:${pad(s.get("minute") ?? 0)}` > now ? today : addDays(today, 1);
        }
      }
      due += `T${pad(hour)}:${pad(s.get("minute") ?? 0)}`;
    }
    rest = `${rest.slice(0, found.index)} ${rest.slice(found.index + found.text.length)}`;
  } else if (repeat) {
    due = now.slice(0, 10);
  }
  if (ordinal !== null) {
    const time = found && due && due.length > 10 ? due.slice(10) : "";
    const today = now.slice(0, 10);
    // This month if it hasn't gone by, otherwise the next one that has that day.
    for (let months = 0; months < 3; months++) {
      const day = addMonths(today, months, ordinal);
      if (Number(day.slice(8)) === ordinal && day >= today) {
        due = day + time;
        break;
      }
    }
  }
  const title = rest
    .replace(/\s+/g, " ")
    .replace(/^[\s,.:;-]+|[\s,.:;-]+$/g, "")
    .replace(/^(to|that|about)\s+/i, "")
    .replace(/\s+(on|at|by|in|this|next|every)$/i, "")
    .trim();
  const shown = title || text.trim();
  return { title: shown.charAt(0).toUpperCase() + shown.slice(1), due, repeat };
}

export function sayWhen(due: string, today: string): string {
  const day = due.slice(0, 10);
  const date = asUtc(day);
  const name =
    day === today
      ? "today"
      : day === addDays(today, 1)
        ? "tomorrow"
        : date.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC", ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" }) });
  if (due.length === 10) return name;
  const [h, m] = due.slice(11).split(":").map(Number);
  return `${name} at ${h % 12 || 12}${m ? `:${pad(m)}` : ""} ${h < 12 ? "AM" : "PM"}`;
}

// "May 3, 1998" or "3 June" as a calendar day; year 0000 if none was said.
export function readDate(text: string, now: string): string | null {
  const found = chrono.parse(text, { instant: asUtc(now), timezone: 0 }, { forwardDate: false })[0];
  const s = found?.start;
  if (!s || !s.isCertain("day") || !s.isCertain("month")) return null;
  const year = s.isCertain("year") ? String(s.get("year")).padStart(4, "0") : "0000";
  return `${year}-${pad(s.get("month")!)}-${pad(s.get("day")!)}`;
}

// The next time a date comes round, today included. 29 February is kept on the
// 28th in other years.
export function nextOccurrence(day: string, yearly: boolean, today: string): string | null {
  if (!yearly) return day >= today ? day : null;
  const [, month, wanted] = day.split("-").map(Number);
  for (let year = Number(today.slice(0, 4)); ; year++) {
    const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const found = `${year}-${pad(month)}-${pad(Math.min(wanted, last))}`;
    if (found >= today) return found;
  }
}
