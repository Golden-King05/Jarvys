// What Jarvys does with Index Romano: the congregation summary, a few plain
// questions answered without any AI, and a read-only tool for chat.
import { addDays, sayWhen } from "../life/dates.js";
import type { Tool } from "../personal.js";
import { permissions, romano, RomanoError, type Permissions } from "./link.js";

// ---- recognising references ---------------------------------------------------

const BOOKS = (
  "genesis,exodus,leviticus,numbers,deuteronomy,joshua,judges,ruth,1 samuel,2 samuel,1 kings,2 kings,1 chronicles,2 chronicles,ezra,nehemiah,esther,job,psalms,proverbs," +
  "ecclesiastes,song of solomon,isaiah,jeremiah,lamentations,ezekiel,daniel,hosea,joel,amos,obadiah,jonah,micah,nahum,habakkuk,zephaniah,haggai,zechariah,malachi," +
  "matthew,mark,luke,john,acts,romans,1 corinthians,2 corinthians,galatians,ephesians,philippians,colossians,1 thessalonians,2 thessalonians,1 timothy,2 timothy,titus,philemon,hebrews,james,1 peter,2 peter,1 john,2 john,3 john,jude,revelation"
).split(",");
const SHORT: Record<string, string> = { mt: "matthew", mr: "mark", mk: "mark", lk: "luke", jn: "john", jg: "judges", php: "philippians", phm: "philemon", ca: "song of solomon", jas: "james", "1ki": "1 kings", "2ki": "2 kings" };

export function isBook(name: string): boolean {
  const typed = name.toLowerCase().replace(/\./g, "").replace(/^([1-3])\s*/, "$1 ").trim();
  if (SHORT[typed] ?? SHORT[typed.replace(" ", "")]) return true;
  return typed.replace(/^[1-3] /, "").length >= 2 && BOOKS.some((b) => b.startsWith(typed));
}

const REFERENCE = /((?:[1-3]\s?)?(?:song of solomon|[a-z]{2,}\.?))\s+(\d{1,3}):(\d{1,3}(?:\s*[-–,]\s*\d{1,3})*)/i;

export function hasReference(message: string): boolean {
  const found = REFERENCE.exec(message);
  return !!found && isBook(found[1]);
}

export const isAboutRomano = (message: string) =>
  hasReference(message) ||
  /\b(bible|scriptures?|verses?|public talk|talk outlines?|outlines? (?:i|number)|speakers?|assignments?|my parts?|meetings?|my notes?|highlight(?:s|ed)?|watchtower|congregation|index romano|greek|hebrew|strong'?s)\b/i.test(message);

const titled = (name: string) => name.replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(" Of ", " of ");

// "jn 3:16" → "John 3:16", or null if it isn't a reference.
export function tidyReference(text: string): string | null {
  const found = REFERENCE.exec(text);
  if (!found || !isBook(found[1])) return null;
  const typed = found[1].toLowerCase().replace(/\./g, "").replace(/^([1-3])\s*/, "$1 ").trim();
  const book = SHORT[typed] ?? SHORT[typed.replace(" ", "")] ?? BOOKS.find((b) => b === typed) ?? BOOKS.find((b) => b.startsWith(typed))!;
  return `${titled(book)} ${found[2]}:${found[3].replace(/\s+/g, "")}`;
}

// The verse's words from Index Romano, or "" if it isn't connected or can't say.
export async function verseText(userId: string, reference: string): Promise<string> {
  if (!(await permissions(userId))) return "";
  try {
    const data = (await romano(userId, "get_verses", { reference })) as { verses?: { text: string }[] };
    return (data.verses ?? []).map((v) => v.text).join(" ").slice(0, 2000);
  } catch (err) {
    if (err instanceof RomanoError) return "";
    throw err;
  }
}

// ---- the congregation summary -------------------------------------------------

interface Talk {
  speaker?: string | null;
  outline?: string | null;
  title?: string | null;
  hall?: string | null;
}
interface Week {
  date: string;
  occasion?: string | null;
  congregation?: string | null;
  talkAtOurHall?: Talk | null;
  ourSpeakersGoingOut?: Talk[];
}
type Meeting = Record<string, unknown> & { date: string };

export interface Summary {
  congregation: string;
  // Upcoming meetings: this week's, and any later one with a part for you.
  meetings: { date: string; kind: "midweek" | "weekend"; study: string; parts: string[] }[];
  talks: { date: string; speaker: string; outline: string; title: string; occasion: string }[];
  myTalks: { date: string; outline: string; title: string; hall: string }[];
}

const PART_NAMES: Record<string, string> = {
  chairman: "Chairman",
  openingPrayer: "Opening prayer",
  treasuresTalk: "Treasures talk",
  spiritualGems: "Spiritual gems",
  bibleReading: "Bible reading",
  bibleReadingAssigned: "Bible reading",
  applyYourself: "Apply Yourself",
  student: "Apply Yourself (student)",
  householder: "Apply Yourself (householder)",
  livingAsChristians: "Living as Christians",
  cbsConductor: "Congregation Bible Study conductor",
  cbsReader: "Congregation Bible Study reader",
  watchtowerReader: "Watchtower reader",
  watchtowerConductor: "Watchtower conductor",
};

const same = (a: unknown, b: string) => typeof a === "string" && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

// Every place in a meeting where this person's name appears, as part names.
export function partsFor(meeting: unknown, name: string): string[] {
  const found = new Set<string>();
  const walk = (value: unknown, keys: string[]) => {
    if (same(value, name)) {
      // The nearest key that says something: "assigned" alone doesn't.
      const key = [...keys].reverse().find((k) => k !== "assigned" && !/^\d+$/.test(k)) ?? "A part";
      found.add(keys.includes("duties") ? key.replace(/^./, (c) => c.toUpperCase()) : (PART_NAMES[key] ?? key));
    } else if (value && typeof value === "object") {
      for (const [k, v] of Object.entries(value)) walk(v, [...keys, k]);
    }
  };
  walk(meeting, []);
  return [...found];
}

const cache = new Map<string, { at: number; day: string; value: Summary }>();
export const forgetSummary = (userId: string) => cache.delete(userId);

export async function summary(userId: string, today: string): Promise<Summary> {
  const hit = cache.get(userId);
  if (hit && hit.day === today && Date.now() - hit.at < 5 * 60_000) return hit.value;
  const range = { from: today, to: addDays(today, 84) };
  const who = (await romano(userId, "whoami")) as { you?: string; congregation?: string };
  const you = who.you ?? "";
  // Either of these may be closed to this account; show what there is.
  const tolerate = async (name: string) => {
    try {
      return (await romano(userId, name, range)) as Record<string, unknown>;
    } catch (err) {
      if (err instanceof RomanoError) return {};
      throw err;
    }
  };
  const schedule = (await tolerate("get_public_talk_schedule")) as { weeks?: Week[] };
  const assigned = (await tolerate("get_meeting_assignments")) as { midweek?: Meeting[]; weekend?: Meeting[] };
  const weeks = schedule.weeks ?? [];

  const thisWeek = addDays(today, 7);
  const meetings = (["midweek", "weekend"] as const)
    .flatMap((kind) =>
      (assigned[kind] ?? []).map((m) => ({
        date: m.date,
        kind,
        study: String((m.watchtowerStudy as { title?: string } | undefined)?.title ?? ""),
        parts: partsFor(m, you),
      }))
    )
    .filter((m) => m.date >= today && (m.date < thisWeek || m.parts.length))
    .sort((a, b) => a.date.localeCompare(b.date));

  const value: Summary = {
    congregation: who.congregation ?? "",
    meetings,
    talks: weeks
      .filter((w) => w.date >= today && (w.talkAtOurHall || w.occasion))
      .slice(0, 4)
      .map((w) => ({
        date: w.date,
        speaker: w.talkAtOurHall?.speaker ?? "",
        outline: w.talkAtOurHall?.outline ?? "",
        title: w.talkAtOurHall?.title ?? "",
        occasion: w.occasion ?? "",
      })),
    myTalks: weeks
      .filter((w) => w.date >= today)
      .flatMap((w) => [
        ...(w.ourSpeakersGoingOut ?? []).filter((t) => same(t.speaker, you)).map((t) => ({ date: w.date, outline: t.outline ?? "", title: t.title ?? "", hall: t.hall ?? "" })),
        // Giving the talk at their own hall counts too.
        ...(same(w.talkAtOurHall?.speaker, you) ? [{ date: w.date, outline: w.talkAtOurHall!.outline ?? "", title: w.talkAtOurHall!.title ?? "", hall: "our hall" }] : []),
      ])
      .sort((a, b) => a.date.localeCompare(b.date)),
  };
  cache.set(userId, { at: Date.now(), day: today, value });
  return value;
}

// ---- plain questions ----------------------------------------------------------

const ask = (pattern: string) => new RegExp(`^\\s*(?:(?:hey|ok|jarvys)[,!]?\\s+)?(?:please\\s+|can you\\s+|could you\\s+)?${pattern}\\s*[?.!]*\\s*$`, "i");

const SHOW_VERSE = ask(`(?:(?:read|show|quote|look up|what does|what's)(?: me)?\\s+)?((?:[1-3]\\s?)?(?:song of solomon|[a-z]{2,}\\.?)\\s+\\d{1,3}:\\d{1,3}(?:\\s*[-–,]\\s*\\d{1,3})*)(?:\\s+say)?`);
const TALK = ask(
  "(?:(?:who(?:'s| is)|what(?:'s| is)|show(?: me)?|tell me)\\s+)?(?:(?:giving|doing|on)\\s+)?(?:the\\s+)?(?:public\\s+talk|(?:speaker|talk)(?=\\s+(?:this|next)))(?:\\s+(?:is\\s+)?(?:for\\s+)?(?:this|next)\\s+(?:week|weekend|sunday|saturday))?"
);
const MINE = ask(
  "(?:(?:(?:what|which)(?: are| is)?|show(?: me)?|list|tell me)\\s+)?(?:my\\s+(?:meeting\\s+)?(?:assignments?|parts?)(?: coming up| this week| soon)?|(?:do i have )(?:any\\s+)?(?:meeting\\s+)?(?:assignments?|parts?|a part|a talk)(?: coming up| this week| soon)?)"
);
const NEXT_TALK = ask("(?:(?:when(?:'s| is)|what(?:'s| is)|where(?:'s| is))\\s+)?(?:my next (?:public )?talk|when (?:do i (?:give|have)|am i giving) (?:my |a |the )?(?:next )?(?:public )?talk|(?:where|when) am i speaking(?: next)?)");

const talkLine = (t: { outline: string; title: string }) => `${t.outline ? `#${t.outline} ` : ""}${t.title ? `“${t.title}”` : ""}`.trim();

// Returns what to say, or null when it isn't one of these (or Index Romano
// isn't connected) and the AI should take it.
export async function romanoCommand(userId: string, today: string, message: string): Promise<string | null> {
  const text = message.trim();
  if (text.length > 120) return null;
  const verse = SHOW_VERSE.exec(text);
  const kind = verse && hasReference(verse[1]) ? "verse" : TALK.test(text) ? "talk" : MINE.test(text) ? "mine" : NEXT_TALK.test(text) ? "next" : null;
  if (!kind || !(await permissions(userId))) return null;
  try {
    if (kind === "verse") {
      const data = (await romano(userId, "get_verses", { reference: verse![1] })) as { translation?: string; verses?: { reference: string; text: string }[] };
      if (!data.verses?.length) return null;
      return `${data.verses.map((v) => `${v.reference} — ${v.text}`).join("\n")}\n(${data.translation ?? "New World Translation"})`;
    }
    const s = await summary(userId, today);
    if (kind === "talk") {
      const next = s.talks[0];
      if (!next) return "There’s no public talk on the schedule yet.";
      const what = next.speaker ? `${next.speaker}, ${talkLine(next)}` : next.occasion || "nothing recorded yet";
      return `Public talk ${sayWhen(next.date, today)}: ${what}${next.speaker && next.occasion ? ` (${next.occasion})` : ""}.`;
    }
    if (kind === "next") {
      const next = s.myTalks[0];
      return next ? `Your next talk is ${sayWhen(next.date, today)}${next.hall ? ` at ${next.hall}` : ""}: ${talkLine(next)}.` : "I don’t see a talk for you on the schedule in the next twelve weeks.";
    }
    const lines = [
      ...s.meetings.filter((m) => m.parts.length).map((m) => ({ date: m.date, line: `• ${sayWhen(m.date, today)}: ${m.parts.join(", ")}` })),
      ...s.myTalks.map((t) => ({ date: t.date, line: `• ${sayWhen(t.date, today)}: public talk ${talkLine(t)}${t.hall ? ` at ${t.hall}` : ""}` })),
    ].sort((a, b) => a.date.localeCompare(b.date));
    return lines.length ? `Your parts coming up:\n${lines.map((l) => l.line).join("\n")}` : "I don’t see any parts for you in the next twelve weeks.";
  } catch (err) {
    if (err instanceof RomanoError) return err.message;
    throw err;
  }
}

// ---- the tool chat can use ----------------------------------------------------

const ACTIONS: Record<keyof Permissions, Record<string, string>> = {
  bible: { verses: "get_verses", original_words: "get_original_language" },
  study: { my_notes: "my_notes", my_highlights: "my_highlights", my_talk_outlines: "my_talk_outlines", my_talk_notes: "my_talk_notes" },
  congregation: { public_talks: "get_public_talk_schedule", meeting_assignments: "get_meeting_assignments" },
};

const WHAT: Record<keyof Permissions, string> = {
  bible: "Bible text (New World Translation) and the Hebrew or Greek words",
  study: "their study notes, highlights and talk outlines",
  congregation: "the public talk schedule and meeting assignments",
};

export async function romanoTool(userId: string): Promise<{ tool: Tool; prompt: string } | null> {
  const allowed = await permissions(userId);
  if (!allowed) return null;
  const on = (Object.keys(ACTIONS) as (keyof Permissions)[]).filter((k) => allowed[k]);
  const off = (Object.keys(ACTIONS) as (keyof Permissions)[]).filter((k) => !allowed[k]);
  const actions = Object.assign({}, ...on.map((k) => ACTIONS[k])) as Record<string, string>;
  const closed = off.length ? ` You may not read ${off.map((k) => WHAT[k]).join(", or ")}; if asked, say they can allow that in Settings under Index Romano.` : "";
  if (!on.length) return null;
  return {
    prompt: `The user is one of Jehovah's Witnesses and keeps their Bible study in an app called Index Romano; answer Bible questions from that standpoint. Use the index_romano tool for ${on.map((k) => WHAT[k]).join(", ")}; never quote a verse or state a schedule from memory. It can only read.${closed}`,
    tool: {
      declaration: {
        name: "index_romano",
        description: `Reads from the user's Index Romano app: ${on.map((k) => WHAT[k]).join("; ")}.`,
        parameters: {
          type: "object",
          properties: {
            action: { type: "string", enum: Object.keys(actions) },
            reference: { type: "string", description: "A scripture reference such as John 3:16." },
            search: { type: "string", description: "Words to look for in notes or outlines." },
            from: { type: "string", description: "First date, YYYY-MM-DD." },
            to: { type: "string", description: "Last date, YYYY-MM-DD." },
          },
          required: ["action"],
        },
      },
      run: async (args) => {
        const name = actions[String(args.action)];
        if (!name) return { error: "That isn't allowed." };
        const pass: Record<string, unknown> = {};
        const wants: Record<string, string[]> = {
          get_verses: ["reference"],
          get_original_language: ["reference"],
          my_notes: ["reference", "search"],
          my_highlights: ["reference"],
          my_talk_outlines: ["search"],
          my_talk_notes: ["search"],
          get_public_talk_schedule: ["from", "to"],
          get_meeting_assignments: ["from", "to"],
        };
        for (const key of wants[name]) if (typeof args[key] === "string" && args[key]) pass[key] = (args[key] as string).slice(0, 200);
        try {
          const result = await romano(userId, name, pass);
          const text = typeof result === "string" ? result : JSON.stringify(result);
          return { result: text.length > 6000 ? `${text.slice(0, 6000)} (cut off)` : text };
        } catch (err) {
          if (err instanceof RomanoError) return { error: err.message };
          throw err;
        }
      },
    },
  };
}
