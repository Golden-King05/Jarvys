// "1-3, 5" → [1, 2, 3, 5]. A range written backwards counts down. Null if any
// part isn't a page in this document.
export function parsePages(text: string, total: number): number[] | null {
  const out: number[] = [];
  for (const part of text.split(",").map((p) => p.trim()).filter(Boolean)) {
    const found = /^(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(part);
    if (!found) return null;
    const from = Number(found[1]);
    const to = Number(found[2] ?? found[1]);
    if (from < 1 || to < 1 || from > total || to > total) return null;
    const step = from <= to ? 1 : -1;
    for (let p = from; p !== to + step; p += step) out.push(p);
    if (out.length > 2000) return null;
  }
  return out.length ? out : null;
}
