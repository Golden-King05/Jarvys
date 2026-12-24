import type { FamilyFact, FamilyPerson } from "../api";

export function fullName(person: FamilyPerson): string {
  return [person.given, person.surname, person.suffix].filter(Boolean).join(" ") || "Unknown name";
}

export function yearOf(fact: FamilyFact | undefined): string | undefined {
  const found = fact?.date?.match(/\b\d{3,4}\b/g);
  return found?.[found.length - 1];
}

export function lifespan(person: FamilyPerson): string {
  const born = yearOf(person.birth);
  const died = yearOf(person.death);
  if (born && died) return `${born}–${died}`;
  if (born) return `b. ${born}`;
  if (died) return `d. ${died}`;
  return "";
}

export function factText(fact: FamilyFact): string {
  // Files abbreviate as "abt." or "bef.", which leaves a stray period once spelled out.
  const date = fact.date?.replace(/\b(about|before|after|estimated|calculated)\./g, "$1");
  return [date, fact.place].filter(Boolean).join(" · ");
}
