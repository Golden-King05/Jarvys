// The chat's side of the everyday items: simple requests done on the spot
// without any AI, a tool for the AI to use for the rest, and what the AI is
// told about the user.
import { addDays, nextOccurrence, readDate, readWhen, sayWhen } from "./dates.js";
import { tidyReference, verseText } from "../romano/features.js";
import { addDate, briefing, comingDates, guessCategory, listName, money, quickTask, spending, toggleTask } from "./actions.js";
import { addItem, listItems, removeItem, updateItem, LifeError } from "./store.js";

export interface LifeContext {
  userId: string;
  // Set once the tool has actually saved or changed something.
  changed?: boolean;
  // The user's wall-clock time, "YYYY-MM-DDTHH:MM".
  now: string;
  city: string;
  // The user is one of Jehovah's Witnesses and wants answers from that view.
  witness?: boolean;
}

const LEAD = "^(?:(?:hey|ok|okay|jarvys|also|and)[,!]?\\s+)*(?:please\\s+|can you\\s+|could you\\s+)?";
const command = (body: string) => new RegExp(LEAD + body, "i");

const REMIND = command("remind me\\s+(.+?)(?:\\s+please)?[.!]*$");
const ADD_TO_LIST = command("(?:add|put)\\s+(.+?)\\s+(?:to|on|onto)\\s+(?:my\\s+|the\\s+)?([\\w' -]{0,30}?)\\s*list(?:\\s+please)?[.!]*$");
const SHOW_LIST = command("(?:what(?:'s|’s| is)|show(?: me)?|read(?: me)?)\\s+(?:on\\s+)?(?:my|the)\\s+([\\w' -]{0,30}?)\\s*list(?:\\s+please)?[?.!]*$");
const NOTE = command("(?:(?:note to self|take a note|make a note|new note|jot (?:this |that )?down|write (?:this |that )?down)\\s*(?::|-|,|\\bthat\\b)|note\\s*:)\\s*([\\s\\S]+)$");
const REMEMBER = command("remember\\s+(?:that\\s+|(?=(?:my|i|i'm|i’m)\\b))([\\s\\S]+?)[.!]*$");
const SPENT = command("(?:i\\s+)?(?:just\\s+)?(?:spent|paid)\\s+\\$?(\\d{1,7}(?:\\.\\d{1,2})?)(?:\\s*(?:dollars|bucks))?(?:\\s+(?:on|for|at)\\s+(.+?))?(?:\\s+(today|yesterday))?[.!]*$");
// "what reminders do I have coming up?"
const COMING = command(
  "(?:(?:tell|show|give|read)(?: me)? |list )?(?:(?:what|which|all)(?: are| is)? )?(?:of )?(?:my |the )?(?:upcoming )?(?:reminders|tasks|to[- ]?dos)(?: (?:do )?i (?:have|got))?(?: (?:coming up|set|this week))?\\s*[?.!]*$"
);
// "jot down on my to-do list that I need to water the fern Saturday"
const WRITE_ON_LIST = command(
  "(?:jot|write|put)(?: this| that)?(?: down)? (?:on|onto) (?:my |the )?([\\w' -]{0,30}?)\\s*list(?:\\s*[:,-]\\s*|\\s+that\\s+|\\s+)(?:i (?:need|have|want) to\\s+)?(.+?)[.!]*$"
);
const BRIEF = command(
  "(?:good morning|brief me|daily briefing|what(?:'s|’s| is) my day(?: look(?:ing)? like)?|what(?:'s|’s| is) (?:on )?(?:for )?(?:my plate )?today|what (?:do i (?:have|need to do)|am i doing) today|what(?:'s|’s| is) on my plate(?: today)?)[?.!]*$"
);

// "Mom's birthday is May 3" — and asking for it back.
const DATE_IS = command("(?:(?:remember|save|add)(?: that)?\\s+)?((?:my\\s+)?[\\w .'’-]{1,40}?(?:birthday|anniversary|baptism))\\s+(?:is|was)\\s+(?:on\\s+)?([\\w ,/.-]{3,30}?)[.!]*$");
const WHEN_IS = command("when(?:'s|’s| is| was)\\s+((?:my\\s+)?[\\w .'’-]{0,40}?(?:birthday|anniversary|baptism))\\s*[?.!]*$");
const MEMORIZE = command("(?:(?:memorize|memorise)\\s+(.+?)|(?:add|save|put)\\s+(.+?)\\s+(?:to|in|on)\\s+(?:my\\s+)?memory (?:verses|scriptures|cards)(?: list)?)(?:\\s+please)?[.!]*$");

const sameTitle = (a: string, b: string) => {
  const plain = (s: string) => s.toLowerCase().replace(/^my\s+/, "").replace(/[’']s?\b/g, "").replace(/\s+/g, " ").trim();
  return plain(a) === plain(b);
};

// "remind me what we said" is a question, not something to save.
const NOT_A_REMINDER = /^(of|what|who|how|why|where|which|again)\b/i;

const items = (text: string) => (text.includes(",") ? text.split(/\s*,\s*(?:and\s+)?|\s+and\s+/) : [text]).map((s) => s.trim()).filter(Boolean).slice(0, 30);

// Returns the reply if this message was a simple command, otherwise null.
export async function plainCommand(context: LifeContext, message: string): Promise<string | null> {
  const { userId, now, city } = context;
  const today = now.slice(0, 10);
  const text = message.trim();
  let m: RegExpExecArray | null;
  try {
    if (BRIEF.test(text)) return await briefing(userId, now, city);
    if (COMING.test(text)) {
      const open = (await listItems(userId, "task")).filter((t) => !t.done && t.due).sort((a, b) => a.due!.localeCompare(b.due!));
      if (!open.length) return "You have no reminders with a date. Say “remind me to …” and when.";
      return `Your reminders:\n${open.slice(0, 20).map((t) => `• ${t.title} (${sayWhen(t.due!, today)})`).join("\n")}`;
    }
    if ((m = WRITE_ON_LIST.exec(text))) {
      const list = await listName(userId, m[1]);
      const task = await quickTask(userId, m[2], now, list);
      return `Added to your ${list} list: ${task.title}${task.due ? ` (${sayWhen(task.due, today)})` : ""}.`;
    }
    // A question about reminding is for the AI.
    if ((m = REMIND.exec(text)) && !text.endsWith("?") && !NOT_A_REMINDER.test(m[1])) {
      const task = await quickTask(userId, m[1], now);
      const when = task.due ? ` ${sayWhen(task.due, today)}` : "";
      return `Saved: ${task.title}${when}${task.repeat ? `, repeating ${task.repeat}` : ""}. It's in ☰ → Planner, where you can add it to your phone's calendar for an alert.`;
    }
    if ((m = ADD_TO_LIST.exec(text))) {
      const list = await listName(userId, m[2]);
      const added = items(m[1]);
      for (const title of added) await addItem(userId, "task", { title: title.slice(0, 200), list });
      return `Added to your ${list} list: ${added.join(", ")}.`;
    }
    if ((m = SHOW_LIST.exec(text))) {
      const list = await listName(userId, m[1]);
      const all = (await listItems(userId, "task")).filter((t) => t.list === list);
      // "show me the endangered species list" is for the AI, not one of theirs.
      if (!all.length && !/^(to-do|shopping|grocery|groceries)$/i.test(list)) return null;
      const open = all.filter((t) => !t.done);
      if (!open.length) return `Your ${list} list is empty.`;
      return `${list}:\n${open.map((t) => `• ${t.title}${t.due ? ` (${sayWhen(t.due, today)})` : ""}`).join("\n")}`;
    }
    if ((m = DATE_IS.exec(text)) && !text.endsWith("?") && readDate(m[2], now)) {
      const item = await addDate(userId, m[1], m[2], now, true);
      const next = nextOccurrence(item.day, true, today)!;
      return `Saved: ${item.title}. Next one is ${sayWhen(next, today)}. It's in ☰ → Planner → Dates.`;
    }
    if ((m = WHEN_IS.exec(text))) {
      const found = (await listItems(userId, "date")).find((d) => sameTitle(d.title, m![1]));
      // Not one of theirs: a question for the AI.
      if (!found) return null;
      const next = nextOccurrence(found.day, found.yearly, today) ?? found.day;
      return `${found.title}: ${sayWhen(next, today)}${found.day.startsWith("0000") ? "" : ` (from ${found.day.slice(0, 4)})`}.`;
    }
    if ((m = MEMORIZE.exec(text))) {
      const reference = tidyReference(m[1] ?? m[2]);
      // "memorize this list" isn't a scripture.
      if (!reference) return null;
      if ((await listItems(userId, "verse")).some((v) => v.reference === reference)) return `${reference} is already in your memory verses.`;
      const words = await verseText(userId, reference);
      await addItem(userId, "verse", { reference, text: words });
      return `Added ${reference} to your memory verses. Practice them in ☰ → Bible reading → Memory verses.`;
    }
    if ((m = NOTE.exec(text))) {
      await addItem(userId, "note", { body: m[1].trim() });
      return "Noted. It's in ☰ → Notes.";
    }
    if ((m = REMEMBER.exec(text)) && !text.endsWith("?")) {
      await addItem(userId, "memory", { text: m[1].trim().slice(0, 300) });
      return "I'll remember that. You can see or remove what I remember in ☰ → Notes.";
    }
    if ((m = SPENT.exec(text))) {
      const amount = Number(m[1]);
      const note = (m[2] ?? "").trim();
      const day = m[3]?.toLowerCase() === "yesterday" ? addDays(today, -1) : today;
      const category = guessCategory(note);
      await addItem(userId, "expense", { amount, note: note.slice(0, 200), category, day });
      const { total } = await spending(userId, day.slice(0, 7));
      return `Logged ${money(amount)}${note ? ` for ${note}` : ""} under ${category}. That's ${money(total)} this month.`;
    }
  } catch (err) {
    if (err instanceof LifeError) return `I couldn't save that (${err.message}).`;
    throw err;
  }
  return null;
}

// Whether the AI should be handed the tool below: about their own things, not
// just any mention of notes or lists.
export const isAboutLife = (message: string) =>
  /\b(my|i)\b[^.?!]{0,60}\b(reminders?|to[- ]?dos?|tasks?|list|notes?|spending|spent|paid|expenses?|budget|habits?|schedule|appointments?)\b/i.test(message) ||
  /\b(reminders?|to[- ]?dos?|tasks?|list|notes?|spending|expenses?|budget|habits?|appointments?)\b[^.?!]{0,60}\b(i|my|me)\b/i.test(message) ||
  /\b(my|our)\b[^.?!]{0,60}\b(birthday|anniversary|memory verses?)\b/i.test(message) ||
  asksToSave(message);

// An instruction to save, change or remove something.
export const asksToSave = (message: string) =>
  /^\s*(?:(?:hey|ok|okay|jarvys|also|and)[,!]?\s+)*(?:please\s+|can you\s+|could you\s+|would you\s+)*(remind me\b|jot\b|write (?:this |that )?down|note (?:down|that)\b|take a note|make a note|remember (?:that|my|i)\b|(?:add|put)\b.{0,80}\blist\b|log\b.{0,60}(?:\$|\bdollars\b|expense|habit)|(?:cross|check|tick) off\b|mark\b.{0,60}\b(?:done|complete|read)|(?:delete|remove|cancel|finish|complete)\b.{0,60}\b(?:reminder|task|to[- ]?do|note|list|expense|habit))/i.test(message);

export const LIFE_PROMPT =
  "You can manage the user's reminders, lists, notes, memories, spending, habits, important dates and memory verses with the my_stuff tool. You know nothing about what they have saved until you look it up with the tool, and nothing is saved, changed or removed unless you call it and it says so. Never claim otherwise. To finish or remove something, list first to get its id. Don't work out dates yourself: pass the words, such as 'Saturday', in 'when'.";

export const LIFE_DECLARATION = {
  name: "my_stuff",
  description: "Read or change the user's reminders, lists, notes, memories, spending, habits, birthdays and other dates, and memory verses.",
  parameters: {
    type: "object",
    properties: {
      action: {
        type: "string",
        enum: ["list_tasks", "add_task", "finish_task", "delete", "add_note", "list_notes", "remember", "add_expense", "spending", "list_habits", "mark_habit", "today", "add_date", "list_dates", "add_verse"],
      },
      text: { type: "string", description: "Task title, note, memory, expense description, habit name, name of a date, or scripture reference." },
      when: { type: "string", description: "When it is due, in plain words, such as 'tomorrow 3pm' or 'every Friday'; for add_date, the date, such as 'May 3, 1998'." },
      list: { type: "string", description: "List name, such as Shopping." },
      amount: { type: "number" },
      id: { type: "string" },
    },
    required: ["action"],
  },
};

export function lifeTool(context: LifeContext) {
  const { userId, now, city } = context;
  const today = now.slice(0, 10);
  return async (args: Record<string, unknown>): Promise<object> => {
    const text = typeof args.text === "string" ? args.text.trim() : "";
    const id = typeof args.id === "string" ? args.id : "";
    const list = typeof args.list === "string" ? args.list : "";
    const wrote = (result: object) => {
      context.changed = true;
      return result;
    };
    try {
      switch (args.action) {
        case "list_tasks": {
          const wanted = list ? await listName(userId, list) : "";
          const tasks = (await listItems(userId, "task")).filter((t) => !t.done && (!wanted || t.list === wanted));
          return { tasks: tasks.slice(0, 60).map((t) => ({ id: t.id, title: t.title, list: t.list, due: t.due, repeat: t.repeat || undefined })) };
        }
        case "add_task": {
          if (!text) return { error: "text is needed" };
          const when = typeof args.when === "string" ? readWhen(args.when, now) : null;
          const fields = { title: text.slice(0, 200), list: await listName(userId, list), due: when?.due ?? null, repeat: when?.repeat ?? "" };
          // A reply that has to be redone can ask for the same thing twice.
          const same = (await listItems(userId, "task")).find(
            (t) => !t.done && t.title.toLowerCase() === fields.title.toLowerCase() && t.list === fields.list && t.due === fields.due
          );
          const task = same ?? (await addItem(userId, "task", fields));
          return wrote({ saved: { title: task.title, list: task.list, due: task.due ? sayWhen(task.due, today) : null, repeat: task.repeat || undefined } });
        }
        case "finish_task": {
          const task = (await listItems(userId, "task")).find((t) => t.id === id);
          if (!task) return { error: "No task with that id. Use list_tasks first." };
          if (!task.done) await toggleTask(userId, task, today);
          return wrote({ finished: task.title });
        }
        case "delete":
          return (await removeItem(userId, id)) ? wrote({ removed: true }) : { error: "Nothing with that id." };
        case "add_note":
          if (!text) return { error: "text is needed" };
          if (!(await listItems(userId, "note")).some((n) => n.body === text.slice(0, 20_000))) await addItem(userId, "note", { body: text.slice(0, 20_000) });
          return wrote({ saved: true });
        case "list_notes": {
          const notes = await listItems(userId, "note");
          const found = text ? notes.filter((n) => `${n.title} ${n.body}`.toLowerCase().includes(text.toLowerCase())) : notes;
          return { notes: found.slice(-15).map((n) => ({ id: n.id, title: n.title || undefined, body: n.body.slice(0, 500) })) };
        }
        case "remember":
          if (!text) return { error: "text is needed" };
          await addItem(userId, "memory", { text: text.slice(0, 300) });
          return wrote({ saved: true });
        case "add_expense": {
          const amount = Number(args.amount);
          if (!(amount > 0)) return { error: "amount is needed" };
          const category = guessCategory(text);
          await addItem(userId, "expense", { amount, note: text.slice(0, 200), category, day: today });
          return wrote({ saved: { amount, category }, month_total: (await spending(userId, today.slice(0, 7))).total });
        }
        case "spending": {
          const recent = (await listItems(userId, "expense")).slice(-15).map((e) => ({ id: e.id, amount: e.amount, note: e.note, category: e.category, day: e.day }));
          return { this_month: await spending(userId, today.slice(0, 7)), recent };
        }
        case "list_habits":
          return { habits: (await listItems(userId, "habit")).map((h) => ({ id: h.id, name: h.name, done_today: h.days.includes(today) })) };
        case "mark_habit": {
          const habit = (await listItems(userId, "habit")).find((h) => h.id === id || h.name.toLowerCase() === text.toLowerCase());
          if (!habit) return { error: "No habit like that. Use list_habits." };
          if (!habit.days.includes(today)) await updateItem(userId, habit.id, { days: [...habit.days, today] });
          return wrote({ marked: habit.name });
        }
        case "add_date": {
          if (!text || typeof args.when !== "string") return { error: "text and when are needed" };
          const yearly = /birthday|anniversary|baptism/i.test(text);
          const item = await addDate(userId, text, args.when, now, yearly);
          return wrote({ saved: { title: item.title, day: item.day } });
        }
        case "list_dates":
          return { coming_up: (await comingDates(userId, today, 366)).slice(0, 30).map((d) => ({ id: d.id, title: d.title, next: d.next, started: d.day.startsWith("0000") ? undefined : d.day })) };
        case "add_verse": {
          const reference = tidyReference(text);
          if (!reference) return { error: "text must be a scripture reference like John 3:16" };
          await addItem(userId, "verse", { reference, text: await verseText(userId, reference) });
          return wrote({ saved: reference });
        }
        case "today":
          return { summary: await briefing(userId, now, city) };
        default:
          return { error: "Unknown action" };
      }
    } catch (err) {
      if (err instanceof LifeError) return { error: err.message };
      throw err;
    }
  };
}

// Told to the AI on every message.
export async function aboutUser(context: LifeContext): Promise<string> {
  const day = new Date(`${context.now}:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
  const lines = [`Where the user is, it is now ${day} ${context.now.replace("T", " ")}; use that for their own date and time without a tool.`];
  if (context.city) lines.push(`Their home town is ${context.city}.`);
  if (context.witness) {
    lines.push(
      "The user is one of Jehovah's Witnesses. Answer questions about the Bible, beliefs and worship from the standpoint of Jehovah's Witnesses, using the New World Translation, and suggest jw.org or wol.jw.org for more. Never invent a quotation or a reference."
    );
  }
  const memories = await listItems(context.userId, "memory");
  if (memories.length) {
    let kept = "";
    for (const m of [...memories].reverse()) {
      if (kept.length + m.text.length > 800) break;
      kept = `${m.text}; ${kept}`;
    }
    lines.push(`Facts the user asked you to remember about them: ${kept.replace(/; $/, "")}.`);
  }
  return lines.join(" ");
}
