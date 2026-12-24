import type { FamilyTree } from "../api";

// Up to this many generations every possible ancestor gets an equal slot,
// filled or not. Beyond it that's impossible (generation 20 alone would have a
// million), so only known people are drawn and they share the space by how
// much their branch needs.
const COMPACT_ABOVE = 6;
// The arc, in chart units, that a person at the end of a branch asks for.
const MIN_ARC = 40;
// A guard against a tree where the same ancestors repeat over and over.
const MAX_SEGMENTS = 6000;
const MAX_GENERATIONS = 100;
const PAD = 12;

export interface FanSegment {
  key: string;
  // Missing for an empty slot.
  id?: string;
  childId: string;
  role: "father" | "mother";
  // 0 is the person in focus, 1 their spouse.
  side: 0 | 1;
  // Which grandparent's line this is, for coloring.
  line: number;
  generation: number;
  // Degrees clockwise from straight up.
  from: number;
  to: number;
  // Has ancestors beyond the last generation shown.
  more: boolean;
}

export interface FanLayout {
  segments: FanSegment[];
  // Outer radius of each generation; rings[0] is the middle circle.
  rings: number[];
  center: number;
  width: number;
  height: number;
}

interface Node extends Omit<FanSegment, "key" | "from" | "to"> {
  parents: Node[];
  weight: number;
}

export function deepestLine(tree: FamilyTree, id: string | undefined): number {
  let level = new Set(id && tree.people[id] ? [id] : []);
  let depth = 0;
  while (level.size > 0 && depth <= MAX_GENERATIONS) {
    const next = new Set<string>();
    for (const personId of level) {
      const person = tree.people[personId];
      if (person?.father) next.add(person.father);
      if (person?.mother) next.add(person.mother);
    }
    level = next;
    if (level.size > 0) depth++;
  }
  return depth;
}

export function buildFanLayout(
  tree: FamilyTree,
  focusId: string,
  spouseId: string | undefined,
  generations: number
): FanLayout {
  const compact = generations > COMPACT_ABOVE;
  // Wider when two people share the middle.
  const rings = [spouseId ? 78 : 58];
  for (let g = 1; g <= generations; g++) rings.push(rings[g - 1] + (compact ? 96 : g <= 3 ? 62 : 92));

  let count = 0;
  const grow = (childId: string | undefined, g: number, side: 0 | 1, line: number, path: Set<string>): Node[] => {
    if (g > generations || count >= MAX_SEGMENTS) return [];
    const child = childId ? tree.people[childId] : undefined;
    const nodes: Node[] = [];
    for (const role of ["father", "mother"] as const) {
      const recorded = child?.[role];
      // `path` stops a mistaken loop in the file from going round forever.
      const id = recorded && !path.has(recorded) && tree.people[recorded] ? recorded : undefined;
      if (compact && !id) continue;
      count++;
      const which = role === "father" ? 0 : 1;
      const ownLine = g === 1 ? which : g === 2 ? line * 2 + which : line;
      if (id) path.add(id);
      const parents = grow(id, g + 1, side, ownLine, path);
      if (id) path.delete(id);
      const middle = (rings[g - 1] + rings[g]) / 2;
      const ownNeed = (MIN_ARC / middle) * (180 / Math.PI);
      const person = id ? tree.people[id] : undefined;
      nodes.push({
        id,
        childId: childId ?? "",
        role,
        side,
        line: ownLine,
        generation: g,
        more: g === generations && Boolean(person?.father || person?.mother),
        parents,
        weight: compact ? Math.max(ownNeed, parents.reduce((sum, p) => sum + p.weight, 0)) : 1,
      });
    }
    return nodes;
  };

  const segments: FanSegment[] = [];
  const place = (nodes: Node[], from: number, to: number) => {
    const total = nodes.reduce((sum, n) => sum + n.weight, 0);
    let start = from;
    for (const { parents, weight, ...node } of nodes) {
      const end = start + ((to - from) * weight) / total;
      segments.push({ ...node, key: `${node.side}-${segments.length}`, from: start, to: end });
      place(parents, start, end);
      start = end;
    }
  };

  if (spouseId) {
    place(grow(focusId, 1, 0, 0, new Set([focusId])), -180, 0);
    place(grow(spouseId, 1, 1, 0, new Set([spouseId])), 0, 180);
  } else {
    // Three quarters of a circle, with the gap at the bottom.
    place(grow(focusId, 1, 0, 0, new Set([focusId])), -135, 135);
  }

  const radius = rings[generations];
  const center = radius + PAD;
  return {
    segments,
    rings,
    center,
    width: center * 2,
    // Without a spouse the ends of the fan sit 45° below the horizontal.
    height: spouseId ? center * 2 : center + Math.max(radius * Math.SQRT1_2, rings[0]) + PAD,
  };
}
