// The chat's side of the everyday items: simple requests done on the spot
// without any AI, a tool for the AI to use for the rest, and what the AI is
// told about the user.
import { addDays, readWhen, sayWhen } from "./dates.js";
import { briefing, guessCategory, listName, money, quickTask, spending, toggleTask } from "./actions.js";
import { addItem, listItems, removeItem, updateItem, LifeError } from "./store.js";

export interface LifeContext {
  userId: string;
  // The user's wall-clock time, "YYYY-MM-DDTHH:MM".
  now: string;
  city: string;
}

const LEAD = "^(?:(?:hey|ok|okay|jarvys|also|and)[,!]?\\s+)*(?:please\\s+|can you\\s+|could you\\s+)?";
const command = (body: string) => new RegExp(LEAD + body, "i");

const REMIND = command("remind me\\s+(.+?)(?:\\s+please)?[.!]*$");
const ADD_TO_LIST = command("(?:add|put)\\s+(.+?)\\s+(?:to|on|onto)\\s+(?:my\\s+|the\\s+)?([\\w' -]{0,30}?)\\s*list(?:\\s+please)?[.!]*$");
const SHOW_LIST = command("(?:what(?:'s|’s| is)|show(?: me)?|read(?: me)?)\\s+(?:on\\s+)?(?:my|the)\\s+([\\w' -]{0,30}?)\\s*list(?:\\s+please)?[?.!]*$");
const NOTE = command("(?:(?:note to self|take a note|make a note|new note|jot (?:this |that )?down|write (?:this |that )?down)\\s*(?::|-|,|\\bthat\\b)|note\\s*:)\\s*([\\s\\S]+)$");
const REMEMBER = command("remember\\s+(?:that\\s+|(?=(?:my|i|i'm|i’m)\\b))([\\s\\S]+?)[.!]*$");
const SPENT = command("(?:i\\s+)?(?:just\\s+)?(?:spent|paid)\\s+\\$?(\\d{1,7}(?:\\.\\d{1,2})?)(?:\\s*(?:dollars|bucks))?(?:\\s+(?:on|for|at)\\s+(.+?))?(?:\\s+(today|yesterday))?[.!]*$");
const BRIEF = command(
  "(?:good morning|brief me|daily briefing|what(?:'s|’s| is) my day(?: look(?:ing)? like)?|what(?:'s|’s| is) (?:on )?(?:for )?(?:my plate )?today|what (?:do i (?:have|need to do)|am i doing) today|what(?:'s|’s| is) on my plate(?: today)?)[?.!]*$"
);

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

// Whether the AI should be handed the tool below.
export const isAboutLife = (message: string) =>
  /\b(remind(er)?s?|to[- ]?dos?|tasks?|(shopping|grocery|packing|to ?do|my) list|lists|notes?|remember|forget|spent|spend(ing)?|expenses?|budget|habits?|my (day|week|schedule)|appointment)\b/i.test(message);

export const asksToSave = (message: string) =>
  /^\s*(please\s+|can you\s+)?(remind me|add .+ (to|on) .+list|remember that|take a note|make a note|log |mark )/i.test(message);

export const LIFE_PROMPT =
  "You can manage the user's reminders, lists, notes, memories, spending and habits with the my_stuff tool. Look things up with it before answering questions about them, and never say something was saved, changed or removed unless the tool said so. To finish or remove something, list first to get its id.";

export const LIFE_DECLARATION = {
  name: "my_stuff",
  description: "Read or change the user's reminders, lists, notes, memories, spending and habits.",
  parameters: {
    type: "object",
    properties: {
      action: {
        type: "string",
        enum: ["list_tasks", "add_task", "finish_task", "delete", "add_note", "list_notes", "remember", "add_expense", "spending", "list_habits", "mark_habit", "today"],
      },
      text: { type: "string", description: "Task title, note, memory, expense description or habit name." },
      when: { type: "string", description: "When it is due, in plain words, such as 'tomorrow 3pm' or 'every Friday'." },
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
          const task = await addItem(userId, "task", { title: text.slice(0, 200), list: await listName(userId, list), due: when?.due ?? null, repeat: when?.repeat ?? "" });
          return { saved: { title: task.title, list: task.list, due: task.due ? sayWhen(task.due, today) : null, repeat: task.repeat || undefined } };
        }
        case "finish_task": {
          const task = (await listItems(userId, "task")).find((t) => t.id === id);
          if (!task) return { error: "No task with that id. Use list_tasks first." };
          if (task.done) return { finished: task.title };
          await toggleTask(userId, task, today);
          return { finished: task.title };
        }
        case "delete":
          return (await removeItem(userId, id)) ? { removed: true } : { error: "Nothing with that id." };
        case "add_note":
          if (!text) return { error: "text is needed" };
          await addItem(userId, "note", { body: text.slice(0, 20_000) });
          return { saved: true };
        case "list_notes": {
          const notes = await listItems(userId, "note");
          const found = text ? notes.filter((n) => `${n.title} ${n.body}`.toLowerCase().includes(text.toLowerCase())) : notes;
          return { notes: found.slice(-15).map((n) => ({ id: n.id, title: n.title || undefined, body: n.body.slice(0, 500) })) };
        }
        case "remember":
          if (!text) return { error: "text is needed" };
          await addItem(userId, "memory", { text: text.slice(0, 300) });
          return { saved: true };
        case "add_expense": {
          const amount = Number(args.amount);
          if (!(amount > 0)) return { error: "amount is needed" };
          const category = guessCategory(text);
          await addItem(userId, "expense", { amount, note: text.slice(0, 200), category, day: today });
          return { saved: { amount, category }, month_total: (await spending(userId, today.slice(0, 7))).total };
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
          return { marked: habit.name };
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
