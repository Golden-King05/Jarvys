// The things that can be done to the everyday items, shared by the screens,
// the plain chat commands and the AI tool.
import { getForecast } from "../weather.js";
import { addDays, nextDue, nextOccurrence, readDate, readWhen, sayWhen } from "./dates.js";
import { addItem, listItems, updateItem, LifeError, type Item } from "./store.js";

export const money = (n: number) => `$${n.toFixed(2)}`;

const CATEGORIES: [string, RegExp][] = [
  ["Gas", /\b(gas|fuel|diesel|shell|exxon|chevron|bp)\b/i],
  ["Groceries", /\b(grocer(y|ies)|walmart|kroger|aldi|costco|food ?lion|publix|safeway|market)\b/i],
  ["Eating out", /\b(lunch|dinner|breakfast|coffee|restaurant|pizza|burger|taco|mcdonald'?s|starbucks|eating out|snacks?)\b/i],
  ["Bills", /\b(bills?|rent|electric|water|internet|phone|insurance|mortgage|subscription)\b/i],
  ["Car", /\b(car|tires?|oil change|repair|mechanic|parking|toll)\b/i],
  ["Health", /\b(doctor|pharmacy|medicine|dentist|gym)\b/i],
  ["Shopping", /\b(amazon|clothes|shoes|target|store)\b/i],
];

export const guessCategory = (note: string) => CATEGORIES.find(([, pattern]) => pattern.test(note))?.[0] ?? "Other";

// "shopping" and "Shopping list" should land on the same list.
export async function listName(userId: string, wanted: string): Promise<string> {
  const name = wanted.trim().replace(/^(my|the)\s+/i, "").replace(/\s+list$/i, "");
  if (!name || /^(to[- ]?do|todo|task|reminder)s?$/i.test(name)) return "To-do";
  const existing = (await listItems(userId, "task")).find((t) => t.list.toLowerCase() === name.toLowerCase());
  return existing?.list ?? name.charAt(0).toUpperCase() + name.slice(1, 40);
}

export async function quickTask(userId: string, text: string, now: string, list = "To-do") {
  const { title, due, repeat } = readWhen(text, now);
  return addItem(userId, "task", { title: title.slice(0, 200), due, repeat, list });
}

// Done for good, or moved on to the next time if it repeats.
export async function toggleTask(userId: string, task: Item<"task">, today: string) {
  if (!task.done && task.repeat && task.due) {
    return updateItem(userId, task.id, { due: nextDue(task.due, task.repeat, today), doneOn: today });
  }
  return updateItem(userId, task.id, { done: !task.done, doneOn: task.done ? null : today });
}

// Open reminders due today or earlier, soonest first.
export async function dueNow(userId: string, today: string) {
  return (await listItems(userId, "task"))
    .filter((t) => !t.done && t.due && t.due.slice(0, 10) <= today)
    .sort((a, b) => a.due!.localeCompare(b.due!));
}

export async function spending(userId: string, month: string) {
  const rows = (await listItems(userId, "expense")).filter((e) => e.day.startsWith(month));
  const byCategory: Record<string, number> = {};
  for (const e of rows) byCategory[e.category] = (byCategory[e.category] ?? 0) + e.amount;
  return { total: rows.reduce((n, e) => n + e.amount, 0), byCategory };
}

// Dates saved by the user that come round within `days`, soonest first.
export async function comingDates(userId: string, today: string, days: number) {
  const until = addDays(today, days);
  return (await listItems(userId, "date"))
    .map((d) => ({ ...d, next: nextOccurrence(d.day, d.yearly, today) }))
    .filter((d): d is typeof d & { next: string } => !!d.next && d.next <= until)
    .sort((a, b) => a.next.localeCompare(b.next));
}

export async function addDate(userId: string, title: string, when: string, now: string, yearly: boolean) {
  let day = readDate(when, now);
  if (!day) throw new LifeError("I couldn't read that date. Try something like May 3, 1998.");
  // A one-off with no year means the next one there is.
  if (!yearly && day.startsWith("0000")) day = nextOccurrence(day, true, now.slice(0, 10))!;
  const name = title.trim().slice(0, 100);
  return addItem(userId, "date", { title: name.charAt(0).toUpperCase() + name.slice(1), day, yearly });
}

// "What's my day look like?"
export async function briefing(userId: string, now: string, city: string): Promise<string> {
  const today = now.slice(0, 10);
  const lines: string[] = [];
  if (city) {
    const weather = await getForecast(city, 1).catch(() => null);
    if (weather && !("error" in weather)) {
      const d = weather.days[0];
      lines.push(`${d.icon} ${weather.location}: ${d.condition}, high ${Math.round(d.highF)}°, low ${Math.round(d.lowF)}°, ${d.precipitationChance}% chance of rain.`);
    }
  }
  const due = await dueNow(userId, today);
  lines.push(
    due.length
      ? `Due: ${due.map((t) => `${t.title}${t.due!.slice(0, 10) < today ? ` (since ${sayWhen(t.due!, today)})` : t.due!.length > 10 ? ` at ${sayWhen(t.due!, today).split(" at ")[1]}` : ""}`).join("; ")}.`
      : "Nothing is due today."
  );
  const coming = (await listItems(userId, "task"))
    .filter((t) => !t.done && t.due && t.due.slice(0, 10) > today && t.due.slice(0, 10) <= addDays(today, 7))
    .sort((a, b) => a.due!.localeCompare(b.due!))
    .slice(0, 5);
  if (coming.length) lines.push(`Coming up: ${coming.map((t) => `${t.title} (${sayWhen(t.due!, today)})`).join("; ")}.`);
  const dates = await comingDates(userId, today, 7);
  if (dates.length) lines.push(`Dates: ${dates.map((d) => `${d.title} (${sayWhen(d.next, today)})`).join("; ")}.`);
  const verses = (await listItems(userId, "verse")).filter((v) => !v.due || v.due <= today).length;
  if (verses) lines.push(`${verses} memory verse${verses === 1 ? "" : "s"} to review.`);
  const habits = (await listItems(userId, "habit")).filter((h) => !h.days.includes(today));
  if (habits.length) lines.push(`Habits left: ${habits.map((h) => h.name).join(", ")}.`);
  return lines.join("\n");
}
