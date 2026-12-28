import { Router, type Response } from "express";
import { z } from "zod";
import { convertCurrency } from "../currency.js";
import { db } from "../db.js";
import { addDate, guessCategory, quickTask, listName, toggleTask } from "../life/actions.js";
import { tidyReference, verseText } from "../romano/features.js";
import { localNow } from "../life/dates.js";
import { addItem, allItems, isKind, listItems, oneItem, removeItem, setOne, updateItem, LifeError } from "../life/store.js";
import { asyncHandler } from "../middleware/asyncHandler.js";
import { requireAuth, type AuthedRequest } from "../middleware/auth.js";
import { getForecast } from "../weather.js";

export const lifeRouter = Router();
lifeRouter.use(requireAuth);

const route = (fn: (req: AuthedRequest, res: Response) => Promise<unknown>) =>
  asyncHandler(async (req: AuthedRequest, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof LifeError) return res.status(400).json({ error: err.message });
      throw err;
    }
  });

const object = z.record(z.unknown());

lifeRouter.get(
  "/items/:kind",
  route(async (req, res) => {
    if (!isKind(req.params.kind)) return res.status(404).json({ error: "Not found" });
    res.json({ items: await listItems(req.userId!, req.params.kind) });
  })
);

lifeRouter.post(
  "/items/:kind",
  route(async (req, res) => {
    const data = object.safeParse(req.body);
    if (!isKind(req.params.kind) || req.params.kind === "reading" || req.params.kind === "budget" || req.params.kind === "ministry" || !data.success) return res.status(400).json({ error: "Invalid input" });
    const item = req.params.kind === "expense" && !data.data.category ? { ...data.data, category: guessCategory(String(data.data.note ?? "")) } : data.data;
    res.status(201).json(await addItem(req.userId!, req.params.kind, item));
  })
);

lifeRouter.patch(
  "/item/:id",
  route(async (req, res) => {
    const data = object.safeParse(req.body);
    if (!data.success) return res.status(400).json({ error: "Invalid input" });
    const updated = await updateItem(req.userId!, req.params.id, data.data);
    if (!updated) return res.status(404).json({ error: "That's no longer there." });
    res.json(updated);
  })
);

lifeRouter.delete(
  "/item/:id",
  route(async (req, res) => {
    await removeItem(req.userId!, req.params.id);
    res.status(204).end();
  })
);

// "Call mom tomorrow at 3" typed into the planner.
lifeRouter.post(
  "/quick",
  route(async (req, res) => {
    const body = z.object({ text: z.string().trim().min(1).max(300), now: z.string().optional(), list: z.string().max(40).optional() }).safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: "Type what it is first." });
    const list = await listName(req.userId!, body.data.list ?? "");
    res.status(201).json(await quickTask(req.userId!, body.data.text, localNow(body.data.now), list));
  })
);

lifeRouter.post(
  "/dates",
  route(async (req, res) => {
    const body = z.object({ title: z.string().trim().min(1).max(100), when: z.string().trim().min(1).max(60), yearly: z.boolean(), now: z.string().optional() }).safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: "Give it a name and a date." });
    res.status(201).json(await addDate(req.userId!, body.data.title, body.data.when, localNow(body.data.now), body.data.yearly));
  })
);

// A memory verse from a reference; the words are filled in from Index Romano
// when it's connected and none were typed.
lifeRouter.post(
  "/verses",
  route(async (req, res) => {
    const body = z.object({ reference: z.string().trim().min(3).max(60), text: z.string().max(2000).default("") }).safeParse(req.body);
    const reference = body.success ? tidyReference(body.data.reference) : null;
    if (!body.success || !reference) return res.status(400).json({ error: "Type a scripture like John 3:16." });
    const text = body.data.text.trim() || (await verseText(req.userId!, reference));
    res.status(201).json(await addItem(req.userId!, "verse", { reference, text }));
  })
);

// Changes to one month of the ministry record. One at a time per account, so
// two quick taps can't make two records for a month.
const writing = new Map<string, Promise<unknown>>();
function inTurn<T>(userId: string, work: () => Promise<T>): Promise<T> {
  const next = (writing.get(userId) ?? Promise.resolve()).then(work, work);
  writing.set(userId, next);
  void next.finally(() => writing.get(userId) === next && writing.delete(userId)).catch(() => {});
  return next;
}

lifeRouter.post(
  "/ministry",
  route(async (req, res) => {
    const body = z
      .object({
        month: z.string().regex(/^\d{4}-\d{2}$/),
        shared: z.boolean().optional(),
        studies: z.number().int().min(0).max(100).optional(),
        add: z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), minutes: z.number().int().min(1).max(1440) }).optional(),
        undo: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: "Invalid input" });
    const { month, shared, studies, add, undo } = body.data;
    const saved = await inTurn(req.userId!, async () => {
      const current = (await listItems(req.userId!, "ministry")).find((m) => m.month === month);
      let log = current?.log ?? [];
      if (add) log = [...log, add];
      if (undo) log = log.slice(0, -1);
      const next = {
        month,
        // Time in the ministry means they shared in it.
        shared: shared ?? (add ? true : (current?.shared ?? false)),
        studies: studies ?? current?.studies ?? 0,
        log,
      };
      return current ? updateItem(req.userId!, current.id, next) : addItem(req.userId!, "ministry", next);
    });
    res.json(saved);
  })
);

lifeRouter.post(
  "/tasks/:id/toggle",
  route(async (req, res) => {
    const task = (await listItems(req.userId!, "task")).find((t) => t.id === req.params.id);
    if (!task) return res.status(404).json({ error: "That's no longer there." });
    res.json(await toggleTask(req.userId!, task, localNow(req.body?.now).slice(0, 10)));
  })
);

lifeRouter.post(
  "/reading",
  route(async (req, res) => {
    const body = z
      .object({ book: z.number().int().min(1).max(66), chapters: z.array(z.number().int().min(1).max(150)).min(1).max(150), read: z.boolean() })
      .safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: "Invalid input" });
    const { book, chapters, read } = body.data;
    const current = await oneItem(req.userId!, "reading");
    const done = new Set(current?.read[book] ?? []);
    for (const c of chapters) if (read) done.add(c);
    else done.delete(c);
    const next = {
      read: { ...current?.read, [book]: [...done].sort((a, b) => a - b) },
      last: read ? { book, chapter: Math.max(...chapters) } : (current?.last ?? null),
    };
    await setOne(req.userId!, "reading", next);
    res.json(next);
  })
);

lifeRouter.put(
  "/budget",
  route(async (req, res) => {
    const monthly = Number(req.body?.monthly);
    if (!(monthly >= 0)) return res.status(400).json({ error: "Enter an amount." });
    await setOne(req.userId!, "budget", { monthly });
    res.json({ monthly });
  })
);

lifeRouter.get(
  "/weather",
  route(async (req, res) => {
    const city = String(req.query.city ?? "").trim().slice(0, 100);
    if (!city) return res.status(400).json({ error: "A town is needed." });
    const forecast = await getForecast(city, 4);
    if ("error" in forecast) return res.status(400).json({ error: forecast.error });
    res.json(forecast);
  })
);

lifeRouter.get(
  "/money",
  route(async (req, res) => {
    const amount = Number(req.query.amount);
    const [from, to] = [String(req.query.from ?? ""), String(req.query.to ?? "")];
    if (!(amount > 0) || !/^[a-z]{3}$/i.test(from) || !/^[a-z]{3}$/i.test(to)) return res.status(400).json({ error: "Enter an amount and two currency codes, like USD and EUR." });
    const result = await convertCurrency(amount, from, to);
    if ("error" in result) return res.status(400).json({ error: result.error });
    res.json(result);
  })
);

// A copy of everything typed into Jarvys, for safekeeping.
lifeRouter.get(
  "/backup",
  route(async (req, res) => {
    const chat = await db.execute({ sql: "SELECT role, content, created_at FROM chat_messages WHERE user_id = ? ORDER BY created_at, rowid", args: [req.userId!] });
    res.json({
      exportedAt: new Date().toISOString(),
      items: await allItems(req.userId!),
      chat: chat.rows.map((r) => ({ role: r.role, content: r.content, createdAt: r.created_at })),
    });
  })
);
