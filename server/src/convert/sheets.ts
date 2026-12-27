// Spreadsheets: Excel, CSV, TSV and JSON, read into plain rows of text.
export interface Sheet {
  name: string;
  rows: string[][];
}

export const MAX_ROWS = 20_000;

export function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const source = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (quoted) {
      if (c === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === delimiter) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && source[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) rows.push([...row, cell]);
  return rows;
}

export function writeDelimited(rows: string[][], delimiter: string): string {
  const quote = (v: string) => (v.includes('"') || v.includes(delimiter) || /[\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return rows.map((r) => r.map(quote).join(delimiter)).join("\r\n") + "\r\n";
}

function rowsFromJson(value: unknown): string[][] {
  const cell = (v: unknown) => (v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));
  const list = Array.isArray(value) ? value : [value];
  if (list.every(Array.isArray)) return (list as unknown[][]).map((r) => r.map(cell));
  if (list.every((v) => v !== null && typeof v === "object" && !Array.isArray(v))) {
    const headers = [...new Set(list.flatMap((v) => Object.keys(v as object)))];
    return [headers, ...list.map((v) => headers.map((h) => cell((v as Record<string, unknown>)[h])))];
  }
  return list.map((v) => [cell(v)]);
}

export function sheetsFromJson(text: string, name: string): Sheet[] {
  let value: unknown;
  try {
    value = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("That JSON file has a mistake in it, so it couldn't be read.");
  }
  // {"People": [...], "Places": [...]} becomes one sheet each.
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const entries = Object.entries(value);
    if (entries.length && entries.every(([, v]) => Array.isArray(v))) return entries.map(([k, v]) => ({ name: k, rows: rowsFromJson(v) }));
  }
  return [{ name, rows: rowsFromJson(value) }];
}

export function sheetsToJson(sheets: Sheet[]): string {
  const records = (rows: string[][]) => {
    const [headers = [], ...rest] = rows;
    const keys = headers.map((h, i) => h || `column${i + 1}`).map((k, i, all) => (all.indexOf(k) === i ? k : `${k}_${i + 1}`));
    return rest.map((r) => Object.fromEntries(keys.map((k, i) => [k, r[i] ?? ""])));
  };
  const value = sheets.length === 1 ? records(sheets[0].rows) : Object.fromEntries(sheets.map((s) => [s.name, records(s.rows)]));
  return JSON.stringify(value, null, 2) + "\n";
}

export async function sheetsFromXlsx(data: Buffer): Promise<Sheet[]> {
  const { default: ExcelJS } = await import("exceljs");
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(data as unknown as Parameters<typeof book.xlsx.load>[0]);
  const text = (v: unknown): string => {
    if (v === null || v === undefined) return "";
    if (v instanceof Date) return v.toISOString().replace(/T00:00:00\.000Z$/, "").replace(/\.000Z$/, "Z");
    if (typeof v !== "object") return String(v);
    const o = v as { result?: unknown; richText?: { text: string }[]; text?: unknown; error?: string; formula?: string; sharedFormula?: string };
    if (o.richText) return o.richText.map((r) => r.text).join("");
    if (o.formula !== undefined || o.sharedFormula !== undefined) return text(o.result);
    if (o.error) return o.error;
    return text(o.text);
  };
  return book.worksheets.map((ws) => {
    const rows: string[][] = [];
    const last = Math.min(ws.rowCount, MAX_ROWS);
    for (let r = 1; r <= last; r++) {
      const values: string[] = [];
      ws.getRow(r).eachCell({ includeEmpty: true }, (c, n) => (values[n - 1] = text(c.value)));
      rows.push(Array.from(values, (v) => v ?? ""));
    }
    return { name: ws.name, rows };
  });
}

export async function sheetsToXlsx(sheets: Sheet[]): Promise<Buffer> {
  const { default: ExcelJS } = await import("exceljs");
  const book = new ExcelJS.Workbook();
  const used = new Set<string>();
  for (const sheet of sheets) {
    let name = sheet.name.replace(/[\\/*?:[\]]/g, " ").slice(0, 28).trim() || "Sheet";
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${name.replace(/ \d+$/, "")} ${n}`;
    used.add(name.toLowerCase());
    const ws = book.addWorksheet(name);
    for (const row of sheet.rows) {
      // Plain numbers become numbers; anything like a ZIP code with a leading zero stays text.
      ws.addRow(row.map((v) => (/^-?(0|[1-9]\d{0,13})(\.\d+)?$/.test(v) ? Number(v) : v)));
    }
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}
