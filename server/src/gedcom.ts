// Reads a GEDCOM family tree (plain, or zipped as some exports are) into the
// compact shape the app draws. Media, notes and sources are left out.
import { inflateRawSync } from "node:zlib";

const MAX_TEXT_BYTES = 30 * 1024 * 1024;

export class GedcomError extends Error {}

export interface Fact {
  date?: string;
  place?: string;
}

export interface Person {
  id: string;
  given: string;
  surname: string;
  suffix?: string;
  title?: string;
  sex?: "M" | "F";
  birth?: Fact;
  // Present but empty means they're known to have died, with no details.
  death?: Fact;
  burial?: Fact;
  father?: string;
  mother?: string;
  spouses: { id: string; married?: Fact; divorced?: boolean }[];
  children: string[];
  // Parent links whose dates can't be right.
  doubts?: { parent: "father" | "mother"; text: string }[];
}

export interface FamilyTree {
  rootId: string;
  people: Record<string, Person>;
}

interface Line {
  tag: string;
  value: string;
  xref?: string;
  children: Line[];
}

function unzipGedcom(buf: Buffer): Buffer {
  // The end-of-central-directory record, searched from the back since it may carry a comment.
  let end = -1;
  for (let i = buf.length - 22; i >= 0 && i >= buf.length - 65557; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new GedcomError("That zip file looks damaged.");

  let offset = buf.readUInt32LE(end + 16);
  for (let n = buf.readUInt16LE(end + 10); n > 0 && buf.readUInt32LE(offset) === 0x02014b50; n--) {
    const method = buf.readUInt16LE(offset + 10);
    const size = buf.readUInt32LE(offset + 20);
    const nameLength = buf.readUInt16LE(offset + 28);
    const name = buf.toString("utf8", offset + 46, offset + 46 + nameLength);
    if (/\.ged$/i.test(name)) {
      const local = buf.readUInt32LE(offset + 42);
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + size);
      if (method === 0) return data;
      if (method === 8) return inflateRawSync(data, { maxOutputLength: MAX_TEXT_BYTES });
      throw new GedcomError("That zip uses a kind of compression this can't read.");
    }
    offset += 46 + nameLength + buf.readUInt16LE(offset + 30) + buf.readUInt16LE(offset + 32);
  }
  throw new GedcomError("There's no .ged file inside that zip.");
}

function decode(buf: Buffer): string {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder("utf-16le").decode(buf);
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder("utf-16be").decode(buf);
  const ansi = /[\r\n]1 CHAR (ANSI|ASCII)/.test(buf.toString("latin1", 0, 2000));
  return new TextDecoder(ansi ? "windows-1252" : "utf-8").decode(buf);
}

function parseRecords(text: string): Line[] {
  const records: Line[] = [];
  const stack: Line[] = [];
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const match = /^\s*(\d+) (?:(@[^@]+@) )?(\S+)(?: (.*))?$/.exec(raw);
    if (!match) continue;
    const level = Number(match[1]);
    const line: Line = { tag: match[3], value: match[4] ?? "", xref: match[2], children: [] };
    const parent = level > 0 ? stack[level - 1] : undefined;
    if (level > 0 && !parent) continue;
    if (parent && (line.tag === "CONC" || line.tag === "CONT")) {
      parent.value += (line.tag === "CONT" ? " " : "") + line.value;
      continue;
    }
    if (parent) parent.children.push(line);
    else records.push(line);
    stack.length = level;
    stack[level] = line;
  }
  return records;
}

const child = (line: Line, tag: string) => line.children.find((c) => c.tag === tag);
const values = (line: Line, tag: string) => line.children.filter((c) => c.tag === tag).map((c) => c.value.trim());

const DATE_WORDS: Record<string, string> = {
  ABT: "about",
  BEF: "before",
  AFT: "after",
  BET: "between",
  AND: "and",
  EST: "estimated",
  CAL: "calculated",
};

function formatDate(raw: string): string {
  return raw.trim().replace(/[A-Za-z]+/g, (word) => {
    const upper = word.toUpperCase();
    if (DATE_WORDS[upper]) return DATE_WORDS[upper];
    if (/^(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)$/.test(upper)) return upper[0] + upper.slice(1).toLowerCase();
    return word;
  });
}

function fact(record: Line, tag: string): Fact | undefined {
  const event = child(record, tag);
  if (!event) return undefined;
  const date = child(event, "DATE")?.value;
  const place = child(event, "PLAC")?.value.trim();
  return { ...(date && { date: formatDate(date) }), ...(place && { place }) };
}

const nonEmpty = (f: Fact | undefined) => (f && (f.date || f.place) ? f : undefined);

export const yearOf = (f: Fact | undefined): number | undefined => {
  const found = f?.date?.match(/\b\d{3,4}\b/g);
  return found ? Number(found[found.length - 1]) : undefined;
};

function toPerson(record: Line): Person {
  const name = child(record, "NAME");
  const [first = "", slashed = "", rest = ""] = (name?.value ?? "").split("/");
  const given = (name && child(name, "GIVN")?.value) || first;
  const surname = (name && child(name, "SURN")?.value) || slashed;
  const suffix = ((name && child(name, "NSFX")?.value) || rest).trim();
  const sex = child(record, "SEX")?.value.trim();
  const title = child(record, "TITL")?.value.trim();
  const birth = nonEmpty(fact(record, "BIRT"));
  const death = fact(record, "DEAT");
  const burial = nonEmpty(fact(record, "BURI"));
  return {
    id: record.xref!.replace(/@/g, ""),
    given: given.trim(),
    surname: surname.trim(),
    ...(suffix && { suffix }),
    ...(title && { title }),
    ...((sex === "M" || sex === "F") && { sex }),
    ...(birth && { birth }),
    ...(death && { death }),
    ...(burial && { burial }),
    spouses: [],
    children: [],
  };
}

export function findDoubts(person: Person, people: Map<string, Person>): Person["doubts"] {
  const born = yearOf(person.birth);
  if (born === undefined) return undefined;
  const who = person.given.split(" ")[0] || "this person";
  const doubts: NonNullable<Person["doubts"]> = [];
  for (const role of ["father", "mother"] as const) {
    const parent = people.get(person[role] ?? "");
    if (!parent) continue;
    const parentBorn = yearOf(parent.birth);
    const parentDied = yearOf(parent.death);
    const age = parentBorn === undefined ? undefined : born - parentBorn;
    if (age !== undefined && age < 0) {
      doubts.push({ parent: role, text: `The ${role} is listed as born after ${who}.` });
    } else if (age !== undefined && (age < 13 || age > (role === "mother" ? 55 : 75))) {
      doubts.push({ parent: role, text: `The ${role} would have been ${age} when ${who} was born.` });
    } else if (parentDied !== undefined && born > parentDied + (role === "mother" ? 0 : 1)) {
      doubts.push({ parent: role, text: `${who} is listed as born after the ${role} died.` });
    }
  }
  return doubts.length ? doubts : undefined;
}

export function parseGedcomFile(file: Buffer): FamilyTree {
  const isZip = file.length > 4 && file.readUInt32LE(0) === 0x04034b50;
  const records = parseRecords(decode(isZip ? unzipGedcom(file) : file));

  const people = new Map<string, Person>();
  const byXref = new Map<string, Person>();
  for (const record of records) {
    if (record.tag !== "INDI" || !record.xref) continue;
    const person = toPerson(record);
    people.set(person.id, person);
    byXref.set(record.xref, person);
  }
  if (people.size === 0) throw new GedcomError("No people were found. Is this a GEDCOM (.ged) family tree file?");

  // How well each child's parent family fits: two known parents beat one, and
  // a birth family beats a step or adoptive one.
  const bestFit = new Map<string, number>();
  for (const family of records) {
    if (family.tag !== "FAM") continue;
    const husband = byXref.get(values(family, "HUSB")[0] ?? "");
    const wife = byXref.get(values(family, "WIFE")[0] ?? "");

    if (husband && wife) {
      const married = nonEmpty(fact(family, "MARR"));
      const divorced = Boolean(child(family, "DIV"));
      for (const [a, b] of [
        [husband, wife],
        [wife, husband],
      ]) {
        if (a.spouses.some((s) => s.id === b.id)) continue;
        a.spouses.push({ id: b.id, ...(married && { married }), ...(divorced && { divorced }) });
      }
    }

    for (const link of family.children.filter((c) => c.tag === "CHIL")) {
      const person = byXref.get(link.value.trim());
      if (!person) continue;
      for (const parent of [husband, wife]) {
        if (parent && !parent.children.includes(person.id)) parent.children.push(person.id);
      }
      const notByBirth = link.children.some((c) => /^_[MF]REL$/.test(c.tag) && /step|adopt|foster/i.test(c.value));
      const fit = (husband ? 1 : 0) + (wife ? 1 : 0) - (notByBirth ? 10 : 0);
      if (fit <= (bestFit.get(person.id) ?? -Infinity)) continue;
      bestFit.set(person.id, fit);
      person.father = husband?.id;
      person.mother = wife?.id;
    }
  }

  for (const person of people.values()) {
    const doubts = findDoubts(person, people);
    if (doubts) person.doubts = doubts;
  }

  return { rootId: people.keys().next().value!, people: Object.fromEntries(people) };
}
