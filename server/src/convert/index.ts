// The one door into file conversion, used by the Tools screen and the chat.
import { blocksFromHtml, blocksFromText, type Block } from "./blocks.js";
import { detectFormat, FORMATS, formatFor, ZIP_MIME, type Format } from "./formats.js";
import { convertMedia } from "./media.js";
import { sheetsFromJson, sheetsFromXlsx, sheetsToJson, sheetsToXlsx, parseDelimited, writeDelimited, MAX_ROWS, type Sheet } from "./sheets.js";
import { toDocx, toHtml, toMarkdown, toPdf, toText } from "./writers.js";

export interface FileData {
  name: string;
  data: Buffer;
}

export interface Converted extends FileData {
  mime: string;
}

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_UNZIPPED_BYTES = 120 * 1024 * 1024;
const MAX_UNZIPPED_SHEET_BYTES = 30 * 1024 * 1024;
// Covers a full-size iPhone photo.
const MAX_PIXELS = 26_000_000;
const MAX_PDF_PAGES = 30;

// A message meant for the person, as opposed to a crash.
export class ConvertError extends Error {}

const stem = (name: string) => name.replace(/\.[a-z0-9]{1,8}$/i, "") || "file";

// The server is small, so conversions take turns.
let line: Promise<unknown> = Promise.resolve();
let waiting = 0;
export function inTurn<T>(job: () => Promise<T>): Promise<T> {
  if (waiting >= 3) return Promise.reject(new ConvertError("The converter is busy. Try again in a moment."));
  waiting++;
  const result = line.then(job);
  line = result.catch(() => {}).finally(() => waiting--);
  return result;
}

// Word and Excel files are zips, and a tiny zip can unpack into gigabytes.
async function checkZip(data: Buffer, limit = MAX_UNZIPPED_BYTES) {
  const { default: JSZip } = await import("jszip");
  const zip = await JSZip.loadAsync(data).catch(() => {
    throw new ConvertError("That file is damaged, or isn't really a Word or Excel file.");
  });
  const total = Object.values(zip.files).reduce((sum, f) => sum + ((f as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0), 0);
  if (total > limit) throw new ConvertError("That file is too big once unpacked.");
}

async function zipUp(files: FileData[], name: string): Promise<Converted> {
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  for (const f of files) zip.file(f.name, f.data);
  return { name: `${name}.zip`, mime: ZIP_MIME, data: await zip.generateAsync({ type: "nodebuffer" }) };
}

// The picture library, set up to keep memory low on a small server.
async function pictureTool() {
  const sharp = (await import("sharp")).default;
  sharp.cache(false);
  sharp.concurrency(1);
  return sharp;
}

// A picture as an upright JPEG or PNG, whatever it started as.
export async function normalPicture(data: Buffer, from: string, maxSide?: number): Promise<{ data: Buffer; kind: "jpg" | "png"; width: number; height: number }> {
  const sharp = await pictureTool();
  let source = data;
  if (from === "heic") {
    const { default: heic } = await import("heic-convert");
    source = Buffer.from(await heic({ buffer: data as unknown as ArrayBufferLike, format: "JPEG", quality: 0.92 }));
  }
  const info = await sharp(source, { limitInputPixels: MAX_PIXELS }).metadata();
  const png = info.hasAlpha === true;
  let picture = sharp(source, { limitInputPixels: MAX_PIXELS }).rotate();
  if (maxSide) picture = picture.resize({ width: maxSide, height: maxSide, fit: "inside", withoutEnlargement: true });
  picture = png ? picture.png() : picture.jpeg({ quality: 90 });
  const out = await picture.toBuffer({ resolveWithObject: true });
  return { data: out.data, kind: png ? "png" : "jpg", width: out.info.width, height: out.info.height };
}

async function picturesToPdf(pictures: { data: Buffer; width: number; height: number }[]): Promise<Buffer> {
  const { default: PDFDocument } = await import("pdfkit");
  const doc = new PDFDocument({ autoFirstPage: false });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  for (const p of pictures) {
    // Page shaped like the picture, no bigger than a sheet of paper on its long side.
    const scale = 792 / Math.max(p.width, p.height);
    const size: [number, number] = [p.width * scale, p.height * scale];
    doc.addPage({ size, margin: 0 });
    doc.image(p.data, 0, 0, { width: size[0], height: size[1] });
  }
  doc.end();
  return done;
}

async function convertPicture(file: FileData, from: Format, to: Format): Promise<Buffer> {
  const sharp = await pictureTool();
  if (to.ext === "pdf") return picturesToPdf([await normalPicture(file.data, from.ext)]);
  const animated = (from.ext === "gif" || from.ext === "webp") && (to.ext === "gif" || to.ext === "webp");
  const source = from.ext === "heic" ? (await normalPicture(file.data, from.ext)).data : file.data;
  let picture = sharp(source, { limitInputPixels: MAX_PIXELS, animated });
  if (!animated) picture = picture.rotate();
  if (to.ext === "jpg") return picture.flatten({ background: "#fff" }).jpeg({ quality: 90 }).toBuffer();
  if (to.ext === "png") return picture.png().toBuffer();
  if (to.ext === "webp") return picture.webp({ quality: 85, effort: 2 }).toBuffer();
  if (to.ext === "gif") return picture.gif().toBuffer();
  if (to.ext === "tiff") return picture.tiff({ compression: "lzw" }).toBuffer();
  // AVIF is very hungry to make, so large pictures are scaled down a little.
  return picture.resize({ width: 3000, height: 3000, fit: "inside", withoutEnlargement: true }).avif({ quality: 60, effort: 1 }).toBuffer();
}

export async function pdfPages(data: Buffer): Promise<string[]> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  // A copy, because the reader takes over the memory it is given.
  const pdf = await getDocumentProxy(new Uint8Array(data)).catch(() => {
    throw new ConvertError("That PDF couldn't be opened. It may be damaged or password protected.");
  });
  const { text } = await extractText(pdf, { mergePages: false });
  await pdf.cleanup();
  return text;
}

async function convertPdfToPictures(file: FileData, to: Format): Promise<Converted> {
  const { getDocumentProxy, renderPageAsImage } = await import("unpdf");
  const canvasImport = () => import("@napi-rs/canvas");
  const pdf = await getDocumentProxy(new Uint8Array(file.data)).catch(() => {
    throw new ConvertError("That PDF couldn't be opened. It may be damaged or password protected.");
  });
  try {
    const count = pdf.numPages;
    if (count > MAX_PDF_PAGES) throw new ConvertError(`That PDF has ${count} pages. I can turn up to ${MAX_PDF_PAGES} into pictures.`);
    const sharp = await pictureTool();
    const pages: FileData[] = [];
    for (let page = 1; page <= count; page++) {
      // Twice the page's own size, but never more than 2000 dots on a side.
      const loaded = await pdf.getPage(page);
      const { width, height } = loaded.getViewport({ scale: 1 });
      const png = await renderPageAsImage(pdf, page, { canvasImport, scale: Math.min(2, 2000 / Math.max(width, height)) });
      const image = sharp(Buffer.from(png)).flatten({ background: "#fff" });
      const data = await (to.ext === "jpg" ? image.jpeg({ quality: 88 }) : image.png()).toBuffer();
      pages.push({ name: `${stem(file.name)}-page-${String(page).padStart(2, "0")}.${to.ext}`, data });
      // Let go of this page's decoded pictures before starting the next.
      loaded.cleanup();
      await pdf.cleanup();
    }
    if (pages.length === 1) return { name: `${stem(file.name)}.${to.ext}`, mime: to.mime, data: pages[0].data };
    return await zipUp(pages, stem(file.name));
  } finally {
    await pdf.cleanup();
  }
}

export async function documentBlocks(file: FileData, from: string): Promise<Block[]> {
  if (from === "docx") {
    await checkZip(file.data);
    const { default: mammoth } = await import("mammoth");
    const { value } = await mammoth.convertToHtml({ buffer: file.data });
    return blocksFromHtml(value);
  }
  if (from === "pdf") {
    const pages = await pdfPages(file.data);
    if (!pages.some((p) => p.trim())) throw new ConvertError("That PDF is pictures of pages with no typed text in it. Turn it into JPG or PNG instead, or ask me in chat to read it.");
    return pages.flatMap((p, i): Block[] => [...(i ? [{ type: "pagebreak" } as Block] : []), ...blocksFromText(p)]);
  }
  const text = file.data.toString("utf8").replace(/^\uFEFF/, "");
  if (from === "html") return blocksFromHtml(text);
  if (from === "md") {
    const { marked } = await import("marked");
    return blocksFromHtml(await marked.parse(text));
  }
  return blocksFromText(text);
}

// Each cell costs far more memory than the few letters in it.
const MAX_CELLS = 150_000;
function checkCells(sheets: Sheet[]): Sheet[] {
  const cells = sheets.reduce((n, s) => n + s.rows.reduce((m, r) => m + r.length, 0), 0);
  if (cells > MAX_CELLS) throw new ConvertError("That spreadsheet has too many cells to convert here (the limit is 150,000).");
  return sheets;
}

export async function readSheets(file: FileData, from: string): Promise<Sheet[]> {
  const title = stem(file.name);
  if (from === "xlsx") {
    await checkZip(file.data, MAX_UNZIPPED_SHEET_BYTES);
    return checkCells(await sheetsFromXlsx(file.data));
  }
  const text = file.data.toString("utf8");
  const sheets = from === "json" ? sheetsFromJson(text, title) : [{ name: title, rows: parseDelimited(text, from === "tsv" ? "\t" : ",") }];
  return checkCells(sheets.map((s) => ({ ...s, rows: s.rows.slice(0, MAX_ROWS) })));
}

async function convertSheets(file: FileData, from: Format, to: Format): Promise<Converted> {
  const sheets = await readSheets(file, from.ext);
  const one = (data: Buffer | string): Converted => ({ name: `${stem(file.name)}.${to.ext}`, mime: to.mime, data: Buffer.from(data) });
  if (!sheets.some((s) => s.rows.length)) throw new ConvertError("That spreadsheet is empty.");
  if (to.ext === "xlsx") return one(await sheetsToXlsx(sheets));
  if (to.ext === "json") return one(sheetsToJson(sheets));
  if (to.ext === "csv" || to.ext === "tsv") {
    // A byte-order mark makes Excel read accented letters correctly.
    const write = (s: Sheet) => (to.ext === "csv" ? "\uFEFF" : "") + writeDelimited(s.rows, to.ext === "tsv" ? "\t" : ",");
    if (sheets.length === 1) return one(write(sheets[0]));
    const parts = sheets.map((s, i) => ({ name: `${s.name.replace(/[^\p{L}\p{N} _-]/gu, "") || `sheet-${i + 1}`}.${to.ext}`, data: Buffer.from(write(s)) }));
    return zipUp(parts, stem(file.name));
  }
  const rows = sheets.reduce((n, s) => n + s.rows.length, 0);
  if (to.ext === "pdf" && rows > 3000) throw new ConvertError("That's too many rows for a readable PDF (the limit is 3,000).");
  const blocks = sheets.flatMap((s): Block[] => [
    ...(sheets.length > 1 ? [{ type: "heading", level: 2, runs: [{ text: s.name }] } as Block] : []),
    { type: "table", rows: s.rows },
  ]);
  return one(to.ext === "pdf" ? await toPdf(blocks) : toHtml(blocks, stem(file.name)));
}

export function formatOf(file: FileData): Format | undefined {
  return detectFormat(file.name, file.data);
}

export function convertFile(file: FileData, target: string): Promise<Converted> {
  const from = formatOf(file);
  const to = formatFor(target);
  if (!from) return Promise.reject(new ConvertError("I don't know how to convert that kind of file."));
  if (to && to.ext === from.ext) return Promise.reject(new ConvertError(`That file is already a ${from.label} file.`));
  if (!to || !from.to.includes(to.ext)) {
    const options = from.to.map((e) => formatFor(e)!.label).join(", ");
    return Promise.reject(new ConvertError(`A ${from.label} file can't become ${to?.label ?? target}. It can become: ${options}.`));
  }
  if (file.data.length > from.maxMb * 1024 * 1024) {
    return Promise.reject(new ConvertError(`${from.label} files can be up to ${from.maxMb} MB.`));
  }
  return inTurn(async () => {
    const done = (data: Buffer): Converted => ({ name: `${stem(file.name)}.${to.ext}`, mime: to.mime, data });
    try {
      if (from.category === "Pictures") return done(await convertPicture(file, from, to));
      if (from.category === "Spreadsheets") return await convertSheets(file, from, to);
      if (from.category === "Audio" || from.category === "Video") return done(await convertMedia(file.data, from.ext, to.ext));
      if (from.ext === "pdf" && (to.ext === "jpg" || to.ext === "png")) return await convertPdfToPictures(file, to);
      const blocks = await documentBlocks(file, from.ext);
      if (to.ext === "pdf") return done(await toPdf(blocks));
      if (to.ext === "docx") return done(await toDocx(blocks));
      const text = to.ext === "html" ? toHtml(blocks, stem(file.name)) : to.ext === "md" ? toMarkdown(blocks) : toText(blocks);
      return done(Buffer.from(text));
    } catch (err) {
      if (err instanceof ConvertError) throw err;
      console.error(`Converting ${from.ext} to ${to.ext} failed:`, err);
      throw new ConvertError("That file couldn't be converted. It may be damaged.");
    }
  });
}

// Several pictures (say, photos of each page of a letter) as one PDF.
export function picturesAsOnePdf(files: FileData[]): Promise<Converted> {
  return inTurn(async () => {
    const pictures = [];
    for (const f of files) pictures.push(await normalPicture(f.data, formatOf(f)!.ext, 2600));
    return { name: `${stem(files[0].name)}.pdf`, mime: "application/pdf", data: await picturesToPdf(pictures) };
  });
}

export { FORMATS };
