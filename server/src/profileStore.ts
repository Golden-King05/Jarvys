// What the user adds about each ancestor: a short note, a life story, dated
// events, and scanned documents and pictures with names highlighted on them.
// Kept apart from the tree so importing a newer file doesn't lose any of it.
import { db, getFamilyTree } from "./db.js";
import type { Fact, FamilyTree, Person } from "./gedcom.js";

await db.executeMultiple(`
  CREATE TABLE IF NOT EXISTS person_profiles (
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    person_id TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    story TEXT NOT NULL DEFAULT '',
    previous_json TEXT,
    updated_by TEXT,
    PRIMARY KEY (owner_id, person_id)
  );
  CREATE TABLE IF NOT EXISTS life_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    person_id TEXT NOT NULL,
    date TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '',
    place TEXT NOT NULL DEFAULT '',
    author TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS family_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    date TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    mime TEXT NOT NULL,
    thumb TEXT NOT NULL DEFAULT '',
    data BLOB NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS family_file_people (
    file_id INTEGER NOT NULL REFERENCES family_files(id) ON DELETE CASCADE,
    person_id TEXT NOT NULL,
    PRIMARY KEY (file_id, person_id)
  );
  CREATE TABLE IF NOT EXISTS family_highlights (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    file_id INTEGER NOT NULL REFERENCES family_files(id) ON DELETE CASCADE,
    person_id TEXT NOT NULL,
    x REAL NOT NULL, y REAL NOT NULL, w REAL NOT NULL, h REAL NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    author TEXT NOT NULL
  );
  -- Pages after the first; page 1 is the family_files row itself.
  CREATE TABLE IF NOT EXISTS family_file_pages (
    file_id INTEGER NOT NULL REFERENCES family_files(id) ON DELETE CASCADE,
    page INTEGER NOT NULL,
    mime TEXT NOT NULL,
    thumb TEXT NOT NULL DEFAULT '',
    data BLOB NOT NULL,
    PRIMARY KEY (file_id, page)
  );
  -- Who the owner wants to stand out on the tree.
  CREATE TABLE IF NOT EXISTS person_marks (
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    person_id TEXT NOT NULL,
    mark TEXT NOT NULL,
    PRIMARY KEY (owner_id, person_id, mark)
  );
  -- How sure anyone is that a person belongs where the tree puts them.
  CREATE TABLE IF NOT EXISTS person_confidence (
    owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    person_id TEXT NOT NULL,
    percent INTEGER NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    author TEXT NOT NULL,
    PRIMARY KEY (owner_id, person_id)
  );
`);

try {
  await db.execute("ALTER TABLE family_highlights ADD COLUMN page INTEGER NOT NULL DEFAULT 1");
} catch (err) {
  if (!(err instanceof Error) || !/duplicate column/i.test(err.message)) throw err;
}

export const MARKS = ["story", "important"] as const;
export type Mark = (typeof MARKS)[number];

export async function getMarks(ownerId: string): Promise<Record<string, Mark[]>> {
  const found = await db.execute({ sql: "SELECT person_id, mark FROM person_marks WHERE owner_id = ?", args: [ownerId] });
  const marks: Record<string, Mark[]> = {};
  for (const r of found.rows) (marks[String(r.person_id)] ??= []).push(String(r.mark) as Mark);
  return marks;
}

export async function setMark(ownerId: string, personId: string, mark: Mark, on: boolean): Promise<void> {
  await db.execute({
    sql: on
      ? "INSERT OR IGNORE INTO person_marks (owner_id, person_id, mark) VALUES (?, ?, ?)"
      : "DELETE FROM person_marks WHERE owner_id = ? AND person_id = ? AND mark = ?",
    args: [ownerId, personId, mark],
  });
}

export type Author = "You" | "Claude" | "Jarvys";

export interface Confidence {
  percent: number;
  reason: string;
  author: string;
}

export async function getConfidences(ownerId: string): Promise<Record<string, Confidence>> {
  const found = await db.execute({
    sql: "SELECT person_id, percent, reason, author FROM person_confidence WHERE owner_id = ?",
    args: [ownerId],
  });
  return Object.fromEntries(
    found.rows.map((r) => [String(r.person_id), { percent: Number(r.percent), reason: String(r.reason), author: String(r.author) }])
  );
}

// A null percent takes the rating away.
export async function setConfidence(
  ownerId: string,
  personId: string,
  percent: number | null,
  reason: string,
  author: Author
): Promise<void> {
  await db.execute(
    percent === null
      ? { sql: "DELETE FROM person_confidence WHERE owner_id = ? AND person_id = ?", args: [ownerId, personId] }
      : {
          sql: `INSERT INTO person_confidence (owner_id, person_id, percent, reason, author) VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(owner_id, person_id) DO UPDATE SET percent = excluded.percent, reason = excluded.reason,
                  author = excluded.author`,
          args: [ownerId, personId, percent, reason, author],
        }
  );
}

export async function findPerson(ownerId: string, personId: string): Promise<{ tree: FamilyTree; person: Person } | null> {
  const stored = await getFamilyTree(ownerId);
  if (!stored) return null;
  const tree: FamilyTree = JSON.parse(stored.json);
  return Object.hasOwn(tree.people, personId) ? { tree, person: tree.people[personId] } : null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

// Sorts "5 Mar 1902", "abt. 1902" or "1902-03-05"; undated things go last.
export function dateKey(date: string): number {
  const iso = date.match(/\b(\d{4})-(\d{1,2})(?:-(\d{1,2}))?\b/);
  if (iso) return Number(iso[1]) * 10000 + Number(iso[2]) * 100 + Number(iso[3] ?? 0);
  const year = date.match(/\b(1\d{3}|20\d{2}|[5-9]\d{2})\b/);
  if (!year) return Number.MAX_SAFE_INTEGER;
  const words = date.toLowerCase().match(/[a-z]+/g) ?? [];
  const month = words.map((w) => MONTHS.indexOf(w.slice(0, 3))).find((i) => i >= 0);
  const day = month === undefined ? undefined : date.match(/\b(\d{1,2})\s+[a-z]{3}/i)?.[1];
  return Number(year[1]) * 10000 + (month === undefined ? 0 : (month + 1) * 100) + Number(day ?? 0);
}

export interface TimelineEntry {
  // Set only for entries the user (or a helper) added.
  eventId?: number;
  fileId?: number;
  date: string;
  title: string;
  details: string;
  place: string;
  author?: string;
  thumb?: string;
}

// What the tree itself already records about someone's life.
function treeEvents(tree: FamilyTree, person: Person): TimelineEntry[] {
  const nameOf = (p: Person) => [p.given, p.surname].filter(Boolean).join(" ") || "someone";
  const entry = (title: string, fact: Fact | undefined, details = ""): TimelineEntry => ({
    date: fact?.date ?? "",
    title,
    details,
    place: fact?.place ?? "",
  });
  const events: TimelineEntry[] = [];
  if (person.birth) events.push(entry("Born", person.birth));
  for (const spouse of person.spouses) {
    const other = tree.people[spouse.id];
    if (other && spouse.married) {
      events.push(entry(`Married ${nameOf(other)}`, spouse.married, spouse.divorced ? "Later divorced." : ""));
    }
  }
  for (const id of person.children) {
    const child = tree.people[id];
    if (child?.birth?.date) events.push(entry(`${nameOf(child)} was born`, child.birth, "Child"));
  }
  if (person.death) events.push(entry("Died", person.death));
  if (person.burial) events.push(entry("Buried", person.burial));
  return events;
}

export async function getProfile(ownerId: string, tree: FamilyTree, person: Person) {
  const [text, events, files] = await Promise.all([
    db.execute({
      sql: "SELECT summary, story, previous_json, updated_by FROM person_profiles WHERE owner_id = ? AND person_id = ?",
      args: [ownerId, person.id],
    }),
    db.execute({
      sql: "SELECT id, date, title, details, place, author FROM life_events WHERE owner_id = ? AND person_id = ?",
      args: [ownerId, person.id],
    }),
    db.execute({
      sql: `SELECT f.id, f.kind, f.title, f.date, f.description, f.mime, f.thumb,
              (SELECT group_concat(h.note, ' · ') FROM family_highlights h WHERE h.file_id = f.id AND h.person_id = p.person_id) AS notes,
              (SELECT count(*) + 1 FROM family_file_pages pg WHERE pg.file_id = f.id) AS pages
            FROM family_files f JOIN family_file_people p ON p.file_id = f.id
            WHERE f.owner_id = ? AND p.person_id = ?`,
      args: [ownerId, person.id],
    }),
  ]);
  const fileList = files.rows
    .map((r) => ({
      id: Number(r.id),
      kind: String(r.kind),
      title: String(r.title),
      date: String(r.date),
      description: String(r.description),
      mime: String(r.mime),
      thumb: String(r.thumb),
      notes: r.notes ? String(r.notes) : "",
      pages: Number(r.pages),
    }))
    .sort((a, b) => dateKey(a.date) - dateKey(b.date));
  const timeline: TimelineEntry[] = [
    ...treeEvents(tree, person),
    ...events.rows.map((r) => ({
      eventId: Number(r.id),
      date: String(r.date),
      title: String(r.title),
      details: String(r.details),
      place: String(r.place),
      author: String(r.author),
    })),
    ...fileList
      .filter((f) => f.date)
      .map((f) => ({ fileId: f.id, date: f.date, title: f.title, details: f.notes || f.description, place: "", thumb: f.thumb })),
  ].sort((a, b) => dateKey(a.date) - dateKey(b.date));

  const row = text.rows[0];
  return {
    personId: person.id,
    marks: (await getMarks(ownerId))[person.id] ?? [],
    confidence: (await getConfidences(ownerId))[person.id] ?? null,
    summary: row ? String(row.summary) : "",
    story: row ? String(row.story) : "",
    // Offered only after someone else rewrote the text.
    canRestore: Boolean(row?.previous_json) && row?.updated_by !== "You",
    updatedBy: row?.updated_by ? String(row.updated_by) : null,
    timeline,
    files: fileList,
  };
}

export async function saveProfileText(
  ownerId: string,
  personId: string,
  text: { summary?: string; story?: string },
  author: Author
): Promise<void> {
  const found = await db.execute({
    sql: "SELECT summary, story FROM person_profiles WHERE owner_id = ? AND person_id = ?",
    args: [ownerId, personId],
  });
  const before = { summary: String(found.rows[0]?.summary ?? ""), story: String(found.rows[0]?.story ?? "") };
  await db.execute({
    sql: `INSERT INTO person_profiles (owner_id, person_id, summary, story, previous_json, updated_by) VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(owner_id, person_id) DO UPDATE SET summary = excluded.summary, story = excluded.story,
            previous_json = excluded.previous_json, updated_by = excluded.updated_by`,
    args: [ownerId, personId, text.summary ?? before.summary, text.story ?? before.story, JSON.stringify(before), author],
  });
}

export async function restoreProfileText(ownerId: string, personId: string): Promise<void> {
  const found = await db.execute({
    sql: "SELECT previous_json FROM person_profiles WHERE owner_id = ? AND person_id = ?",
    args: [ownerId, personId],
  });
  if (!found.rows[0]?.previous_json) return;
  await saveProfileText(ownerId, personId, JSON.parse(String(found.rows[0].previous_json)), "You");
}

export interface EventInput {
  date: string;
  title: string;
  details: string;
  place: string;
}

export async function addLifeEvent(ownerId: string, personId: string, e: EventInput, author: Author): Promise<boolean> {
  // A retried reply mustn't record the same thing twice.
  const same = await db.execute({
    sql: "SELECT 1 FROM life_events WHERE owner_id = ? AND person_id = ? AND title = ? AND date = ?",
    args: [ownerId, personId, e.title, e.date],
  });
  if (same.rows.length) return false;
  await db.execute({
    sql: "INSERT INTO life_events (owner_id, person_id, date, title, details, place, author) VALUES (?, ?, ?, ?, ?, ?, ?)",
    args: [ownerId, personId, e.date, e.title, e.details, e.place, author],
  });
  return true;
}
