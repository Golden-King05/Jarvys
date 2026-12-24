// Edits to a stored family tree. Each batch remembers the people it touched as
// they were, so it can be undone.
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { findDoubts, type FamilyTree, type Person } from "./gedcom.js";

const text = z.string().max(200);
const fact = z.object({ date: text.optional(), place: text.optional() });
const details = {
  given: text.optional(),
  surname: text.optional(),
  suffix: text.nullish(),
  title: text.nullish(),
  sex: z.enum(["M", "F"]).nullish(),
  birth: fact.nullish(),
  death: fact.nullish(),
  burial: fact.nullish(),
};

export const editSchema = z.discriminatedUnion("type", [
  // Change someone's details; null removes one.
  z.object({ type: z.literal("update"), id: text, set: z.object(details).strict() }),
  // Set or clear one parent.
  z.object({ type: z.literal("parent"), childId: text, role: z.enum(["father", "mother"]), parentId: text.nullable() }),
  // Add a person, optionally as someone's parent or spouse.
  z.object({
    type: z.literal("add"),
    person: z.object(details).strict(),
    parentOf: z.object({ childId: text, role: z.enum(["father", "mother"]) }).optional(),
    spouseOf: text.optional(),
  }),
]);

export type TreeEdit = z.infer<typeof editSchema>;

export class EditError extends Error {}

// People as they were before a batch; null for one the batch created.
export type Snapshot = Record<string, Person | null>;

const nameOf = (p: Person) => [p.given, p.surname].filter(Boolean).join(" ") || "Unknown name";

export function applyEdits(tree: FamilyTree, edits: TreeEdit[]): { before: Snapshot; summary: string } {
  const before: Snapshot = {};
  const lines: string[] = [];
  const get = (id: string) => {
    const person = Object.hasOwn(tree.people, id) ? tree.people[id] : undefined;
    if (!person) throw new EditError(`No person with id ${id}.`);
    return person;
  };
  // Call before changing someone.
  const touch = (id: string) => {
    // get() first: it rejects ids like "__proto__", which `in` would let through.
    const person = get(id);
    if (!Object.hasOwn(before, id)) before[id] = structuredClone(person);
    return person;
  };
  const isAncestor = (ancestor: string, of: string) => {
    const seen = new Set<string>();
    const queue = [of];
    while (queue.length) {
      const id = queue.pop()!;
      if (id === ancestor) return true;
      if (seen.has(id)) continue;
      seen.add(id);
      const p = tree.people[id];
      if (p?.father) queue.push(p.father);
      if (p?.mother) queue.push(p.mother);
    }
    return false;
  };
  const setParent = (childId: string, role: "father" | "mother", parentId: string | null) => {
    const child = touch(childId);
    const old = child[role];
    if (parentId && isAncestor(childId, parentId)) throw new EditError("That would make someone their own ancestor.");
    if (old && old !== child[role === "father" ? "mother" : "father"] && tree.people[old]) {
      const previous = touch(old);
      previous.children = previous.children.filter((id) => id !== childId);
    }
    if (parentId) {
      const parent = touch(parentId);
      if (!parent.children.includes(childId)) parent.children.push(childId);
      child[role] = parentId;
      lines.push(`Set ${nameOf(parent)} as ${role} of ${nameOf(child)}`);
    } else {
      delete child[role];
      lines.push(`Removed the ${role} of ${nameOf(child)}`);
    }
  };

  for (const edit of edits) {
    if (edit.type === "update") {
      const person = touch(edit.id) as unknown as Record<string, unknown>;
      const name = nameOf(tree.people[edit.id]);
      for (const [key, value] of Object.entries(edit.set)) {
        if (value === null) delete person[key];
        else if (value !== undefined) person[key] = value;
      }
      lines.push(`Updated ${name}: ${Object.keys(edit.set).join(", ")}`);
    } else if (edit.type === "parent") {
      setParent(edit.childId, edit.role, edit.parentId);
    } else {
      const id = `N${randomUUID().slice(0, 8)}`;
      before[id] = null;
      const given = Object.fromEntries(Object.entries(edit.person).filter(([, v]) => v !== null && v !== undefined));
      tree.people[id] = { given: "", surname: "", ...given, id, spouses: [], children: [] } as Person;
      lines.push(`Added ${nameOf(tree.people[id])}`);
      if (edit.parentOf) setParent(edit.parentOf.childId, edit.parentOf.role, id);
      if (edit.spouseOf) {
        const other = touch(edit.spouseOf);
        other.spouses.push({ id });
        tree.people[id].spouses.push({ id: other.id });
      }
    }
  }
  refreshDoubts(tree, Object.keys(before));
  return { before, summary: lines.join("; ") };
}

export function undoEdits(tree: FamilyTree, before: Snapshot): void {
  for (const [id, person] of Object.entries(before)) {
    if (person) tree.people[id] = person;
    else delete tree.people[id];
  }
  refreshDoubts(tree, Object.keys(before));
}

// A changed person can raise or settle a doubt about themselves or their children.
function refreshDoubts(tree: FamilyTree, ids: string[]) {
  const people = new Map(Object.entries(tree.people));
  const affected = new Set(ids.flatMap((id) => [id, ...(tree.people[id]?.children ?? [])]));
  for (const id of affected) {
    const person = tree.people[id];
    if (!person) continue;
    const doubts = findDoubts(person, people);
    if (doubts) person.doubts = doubts;
    else delete person.doubts;
  }
}
