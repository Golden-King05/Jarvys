// Things answered on the spot without any AI: sums, unit conversions, days
// until a date, timers and opening a screen.
import { nextOccurrence, readDate } from "./life/dates.js";
import { listItems } from "./life/store.js";

// Something for the app to do as well as showing the reply.
export type AppCommand = { type: "timer"; ms: number; label: string } | { type: "stopTimer" } | { type: "open"; screen: string };

export interface Instant {
  reply: string;
  app?: AppCommand;
}

const LEAD = "^\\s*(?:(?:hey|ok|okay|jarvys|and|also)[,!]?\\s+)*(?:please\\s+|can you\\s+|could you\\s+)?";
const ask = (body: string) => new RegExp(`${LEAD}${body}(?:\\s+please)?\\s*[?.!]*\\s*$`, "i");

// ---- sums ----------------------------------------------------------------------

// Reads the sum itself; nothing is ever run as code.
export function calculate(input: string): number | null {
  const text = input.replace(/,(?=\d{3}\b)/g, "").replace(/\s+/g, "");
  if (!text || text.length > 120) return null;
  let at = 0;
  let depth = 0;
  const eat = (c: string) => (text[at] === c ? (at++, true) : false);

  function number(): { value: number; percent: boolean } | null {
    if (++depth > 60) return null;
    if (eat("-")) {
      const n = number();
      return n && { ...n, value: -n.value };
    }
    let value: number;
    if (eat("(")) {
      const inner = sum();
      if (inner === null || !eat(")")) return null;
      value = inner;
    } else {
      const found = /^(\d+\.?\d*|\.\d+)/.exec(text.slice(at));
      if (!found) return null;
      at += found[0].length;
      value = Number(found[0]);
    }
    const percent = eat("%");
    return { value: percent ? value / 100 : value, percent };
  }

  function product(): { value: number; percent: boolean } | null {
    let left = number();
    while (left && (text[at] === "*" || text[at] === "/")) {
      const op = text[at++];
      const right = number();
      if (!right) return null;
      left = { value: op === "*" ? left.value * right.value : left.value / right.value, percent: false };
    }
    return left;
  }

  // After + or −, "15%" means percent of what came before.
  function sum(): number | null {
    const first = product();
    if (!first) return null;
    let total = first.value;
    while (text[at] === "+" || text[at] === "-") {
      const op = text[at++];
      const next = product();
      if (!next) return null;
      const amount = next.percent ? total * next.value : next.value;
      total = op === "+" ? total + amount : total - amount;
    }
    return total;
  }

  const result = sum();
  return result !== null && at === text.length && Number.isFinite(result) ? result : null;
}

const show = (n: number) => Number(n.toFixed(6)).toLocaleString("en-US", { maximumFractionDigits: 6 });

const TIP = ask("(?:(?:what(?:'s|’s| is)|calculate|figure)\\s+)?(?:a\\s+)?(\\d{1,2}(?:\\.\\d+)?)\\s*(?:%|percent)\\s+tip\\s+(?:on|for|of)\\s+\\$?(\\d[\\d,]*(?:\\.\\d+)?)(?:\\s*dollars)?");
const SUM = ask("(what(?:'s|’s| is)|calculate|compute|how much is)?\\s*([-(]?\\$?\\d[\\d\\s.,$%()+\\-*/×÷x]*(?:(?:plus|minus|times|multiplied by|divided by|percent of|percent|% of)[\\d\\s.,$%()+\\-*/×÷x]*)*)(?:\\s*=)?");

function sumAnswer(message: string): string | null {
  const tip = TIP.exec(message);
  if (tip) {
    const bill = Number(tip[2].replace(/,/g, ""));
    const extra = (bill * Number(tip[1])) / 100;
    return `A ${tip[1]}% tip on $${bill.toFixed(2)} is $${extra.toFixed(2)}, making $${(bill + extra).toFixed(2)} in all.`;
  }
  const found = SUM.exec(message);
  if (!found) return null;
  const typed = found[2].trim();
  // Dates, phone codes and the like are not sums: "9/11", "4x4", "3-1-1".
  if (!/^(calculate|compute)/i.test(found[1] ?? "") && /^\d+(?:[-/x]\d+)+$/i.test(typed)) return null;
  const sum = typed
    .replace(/percent of|% of/gi, "%*")
    .replace(/percent/gi, "%")
    .replace(/plus/gi, "+")
    .replace(/minus/gi, "-")
    .replace(/times|multiplied by|×|x/gi, "*")
    .replace(/divided by|÷/gi, "/")
    .replace(/\$/g, "");
  // A lone number is not a question about arithmetic.
  if (!/[\d)%]\s*[-+*/]|%\*/.test(sum)) return null;
  const value = calculate(sum);
  if (value === null) return null;
  return `${typed} = ${show(value)}`;
}

// ---- units ---------------------------------------------------------------------

interface Unit {
  kind: string;
  size: number;
  name: string;
}

const UNITS: Record<string, Unit> = {};
const unit = (kind: string, size: number, name: string, ...also: string[]) => {
  for (const word of [name, ...also]) UNITS[word] = { kind, size, name };
};
unit("length", 0.001, "mm", "millimeter", "millimeters", "millimetres");
unit("length", 0.01, "cm", "centimeter", "centimeters", "centimetres");
unit("length", 1, "meters", "m", "meter", "metres", "metre");
unit("length", 1000, "km", "kilometer", "kilometers", "kilometres", "kilometre", "kms");
unit("length", 0.0254, "inches", "in", "inch");
unit("length", 0.3048, "feet", "ft", "foot");
unit("length", 0.9144, "yards", "yd", "yard", "yds");
unit("length", 1609.344, "miles", "mi", "mile");
unit("weight", 0.001, "grams", "g", "gram");
unit("weight", 1, "kg", "kilogram", "kilograms", "kilo", "kilos", "kgs");
unit("weight", 0.028349523125, "ounces", "oz", "ounce");
unit("weight", 0.45359237, "pounds", "lb", "lbs", "pound");
unit("volume", 0.001, "mL", "ml", "milliliter", "milliliters", "millilitres");
unit("volume", 1, "liters", "l", "liter", "litre", "litres");
unit("volume", 0.00492892159375, "teaspoons", "tsp", "teaspoon");
unit("volume", 0.01478676478125, "tablespoons", "tbsp", "tablespoon");
unit("volume", 0.0295735295625, "fluid ounces", "fl oz", "fluid ounce");
unit("volume", 0.2365882365, "cups", "cup");
unit("volume", 0.473176473, "pints", "pt", "pint");
unit("volume", 0.946352946, "quarts", "qt", "quart");
unit("volume", 3.785411784, "gallons", "gal", "gallon");
unit("speed", 0.44704, "mph", "miles per hour");
unit("speed", 0.2777777778, "km/h", "kph", "kilometers per hour");
unit("heat", 0, "°F", "f", "fahrenheit", "degrees f", "degrees fahrenheit", "°f");
unit("heat", 1, "°C", "c", "celsius", "centigrade", "degrees c", "degrees celsius", "°c");

const SINGULAR: Record<string, string> = { inches: "inch", feet: "foot", mph: "mph", "km/h": "km/h", "°F": "°F", "°C": "°C" };

const NAMES = Object.keys(UNITS)
  .sort((a, b) => b.length - a.length)
  .join("|");
const CONVERT = ask(`(?:(?:what(?:'s|’s| is)|convert|change)\\s+)?(-?\\d[\\d,]*(?:\\.\\d+)?)\\s*(${NAMES})\\s+(?:to|in|into|as)\\s+(${NAMES})`);
const HOW_MANY = ask(`how (?:many|much)\\s+(${NAMES})\\s+(?:are\\s+)?(?:in|is)\\s+(?:(an?|one)|(-?\\d[\\d,]*(?:\\.\\d+)?))\\s*(${NAMES})(?:\\s+(?:are )?there)?`);

function unitAnswer(message: string): string | null {
  const plain = CONVERT.exec(message);
  const many = plain ? null : HOW_MANY.exec(message);
  if (!plain && !many) return null;
  const value = plain ? Number(plain[1].replace(/,/g, "")) : many![2] ? 1 : Number(many![3].replace(/,/g, ""));
  const from = UNITS[(plain ? plain[2] : many![4]).toLowerCase()];
  const to = UNITS[(plain ? plain[3] : many![1]).toLowerCase()];
  if (!from || !to || from.kind !== to.kind) return null;
  const out = from.kind === "heat" ? (from.name === to.name ? value : from.name === "°F" ? ((value - 32) * 5) / 9 : (value * 9) / 5 + 32) : (value * from.size) / to.size;
  const tidy = (n: number) => Number(n.toFixed(Math.abs(n) >= 100 ? 1 : Math.abs(n) >= 1 ? 2 : 4)).toLocaleString("en-US", { maximumFractionDigits: 4 });
  const named = (n: number, name: string) => (n === 1 ? (SINGULAR[name] ?? name.replace(/s$/, "")) : name);
  return `${value.toLocaleString("en-US")} ${named(value, from.name)} is ${tidy(out)} ${named(Number(tidy(out).replace(/,/g, "")), to.name)}.`;
}

// ---- timers --------------------------------------------------------------------

const AMOUNT = "(\\d{1,3}(?:\\.\\d)?|an?|one|two|three|four|five|ten|fifteen|twenty|thirty|forty[- ]five|sixty)";
const SPAN = `${AMOUNT}[- ]?(hours?|hrs?|minutes?|mins?|seconds?|secs?)`;
const LENGTH = `${SPAN}(?:(?:\\s*,?\\s*(?:and\\s+)?)${SPAN})?`;
const WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, ten: 10, fifteen: 15, twenty: 20, thirty: 30, "forty five": 45, "forty-five": 45, sixty: 60 };
const WHAT_FOR = "(?:\\s+(?:for|to)\\s+(?:the\\s+|my\\s+)?([\\w' -]{2,40}?))?";
const TIMER = [
  ask(`(?:set|start|make|create)(?: me)?(?: an?| the)?\\s+(?:timer\\s+(?:for\\s+)?${LENGTH})${WHAT_FOR}`),
  ask(`(?:(?:set|start|make|create)(?: me)?(?: an?| the)?\\s+)?${LENGTH}\\s+timer${WHAT_FOR}`),
  ask(`timer\\s+(?:for\\s+)?${LENGTH}${WHAT_FOR}`),
];
const STOP_TIMER = ask("(?:stop|cancel|clear|turn off|end)\\s+(?:the\\s+|my\\s+)?timer");

const seconds = (amount: string | undefined, name: string | undefined) => {
  if (!amount || !name) return 0;
  const n = WORDS[amount.toLowerCase()] ?? Number(amount);
  return n * (/^h/i.test(name) ? 3600 : /^m/i.test(name) ? 60 : 1);
};

function timerAnswer(message: string): Instant | null {
  if (STOP_TIMER.test(message)) return { reply: "Timer cleared.", app: { type: "stopTimer" } };
  const found = TIMER.map((p) => p.exec(message)).find(Boolean);
  if (!found) return null;
  const total = Math.round(seconds(found[1], found[2]) + seconds(found[3], found[4]));
  if (total < 1 || total > 24 * 3600) return null;
  const label = (found[5] ?? "").trim();
  const parts = [
    [Math.floor(total / 3600), "hour"],
    [Math.floor((total % 3600) / 60), "minute"],
    [total % 60, "second"],
  ]
    .filter(([n]) => n)
    .map(([n, name]) => `${n} ${name}${n === 1 ? "" : "s"}`)
    .join(" ");
  return { reply: `Timer set for ${parts}${label ? ` for ${label}` : ""}. It can only ring while Jarvys stays open.`, app: { type: "timer", ms: total * 1000, label } };
}

// ---- opening screens -------------------------------------------------------------

const SCREENS: Record<string, [string, string]> = {
  today: ["today", "Today"],
  planner: ["planner", "the Planner"],
  notes: ["notes", "Notes"],
  "bible reading": ["reading", "Bible reading"],
  ministry: ["ministry", "Ministry"],
  trackers: ["trackers", "Trackers"],
  tools: ["tools", "Tools"],
  converter: ["tools", "Tools"],
  scanner: ["inventory", "the Scanner"],
  settings: ["settings", "Settings"],
  map: ["map", "the Map"],
  genealogy: ["genealogy", "Genealogy"],
  "family tree": ["genealogy", "Genealogy"],
  jlosme: ["editor", "JLOSME"],
};
const OPEN = ask(`(?:open|go to|take me to|switch to)\\s+(?:the\\s+|my\\s+)?(${Object.keys(SCREENS).join("|")})(?:\\s+(?:screen|page|tab))?`);

// ---- days until ------------------------------------------------------------------

const UNTIL = ask("how (?:many (?:days|sleeps)|long)\\s+(?:is it\\s+|are there\\s+|do we have\\s+)?(?:until|till|til|to)\\s+(.{3,60}?)");

async function untilAnswer(userId: string, message: string, now: string): Promise<string | null> {
  const found = UNTIL.exec(message);
  if (!found) return null;
  const today = now.slice(0, 10);
  const plain = (s: string) => s.toLowerCase().replace(/^(my|the)\s+/, "").replace(/[’']s?\b/g, "").replace(/\s+/g, " ").trim();
  const saved = (await listItems(userId, "date")).find((d) => plain(d.title) === plain(found[1]));
  let next: string | null = saved ? nextOccurrence(saved.day, saved.yearly, today) : null;
  if (!saved) {
    const day = readDate(found[1], now);
    // Only a calendar date on its own, not "until I can retire in May 2040".
    if (!day || found[1].split(/\s+/).length > 4) return null;
    next = nextOccurrence(day, day.startsWith("0000"), today);
  }
  if (!next) return null;
  const days = Math.round((Date.parse(next) - Date.parse(today)) / 86_400_000);
  const date = new Date(`${next}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  const subject = saved ? saved.title : date;
  if (days === 0) return `${subject} is today.`;
  return `${days} day${days === 1 ? "" : "s"} until ${subject}${saved ? `, on ${date}` : ""}.`;
}

export async function instantAnswer(userId: string, message: string, now: string): Promise<Instant | null> {
  if (message.length > 160) return null;
  const timer = timerAnswer(message);
  if (timer) return timer;
  const open = OPEN.exec(message);
  if (open) {
    const [screen, name] = SCREENS[open[1].toLowerCase()];
    return { reply: `Opening ${name}.`, app: { type: "open", screen } };
  }
  const reply = sumAnswer(message) ?? unitAnswer(message) ?? (await untilAnswer(userId, message, now));
  return reply ? { reply } : null;
}
