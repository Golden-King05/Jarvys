// What can be turned into what. The app reads this list from the server, so
// the Tools screen and the chat always agree.

export type Category = "Pictures" | "Documents" | "Spreadsheets" | "Audio" | "Video";

export interface Format {
  ext: string;
  label: string;
  category: Category;
  mime: string;
  to: string[];
  // Largest file the Tools screen takes. The chat has its own, smaller limit.
  maxMb: number;
}

const PICTURES_OUT = ["jpg", "png", "webp", "gif", "tiff", "avif", "pdf"];
const AUDIO_OUT = ["mp3", "wav", "m4a", "ogg", "flac"];

const without = (list: string[], ext: string) => list.filter((e) => e !== ext);

// Measured for a server with 512 MB of memory: text and spreadsheets take many
// times their size to work on, while pictures and recordings don't.
const maxMbFor = (category: Category, ext: string) =>
  ext === "docx" ? 25 : category === "Spreadsheets" ? 3 : category === "Documents" && ext !== "pdf" ? 2 : 50;

const make = (category: Category, ext: string, label: string, mime: string, to: string[]): Format => ({
  maxMb: maxMbFor(category, ext),
  ext,
  label,
  category,
  mime,
  to: without(to, ext),
});

export const FORMATS: Format[] = [
  make("Pictures", "jpg", "JPG", "image/jpeg", PICTURES_OUT),
  make("Pictures", "png", "PNG", "image/png", PICTURES_OUT),
  make("Pictures", "heic", "HEIC (iPhone)", "image/heic", PICTURES_OUT),
  make("Pictures", "webp", "WEBP", "image/webp", PICTURES_OUT),
  make("Pictures", "gif", "GIF", "image/gif", PICTURES_OUT),
  make("Pictures", "tiff", "TIFF", "image/tiff", PICTURES_OUT),
  make("Pictures", "avif", "AVIF", "image/avif", PICTURES_OUT),
  make("Pictures", "svg", "SVG", "image/svg+xml", PICTURES_OUT),

  make("Documents", "pdf", "PDF", "application/pdf", ["docx", "txt", "md", "html", "jpg", "png"]),
  make("Documents", "docx", "Word", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ["pdf", "txt", "md", "html"]),
  make("Documents", "txt", "Text", "text/plain", ["pdf", "docx", "md", "html"]),
  make("Documents", "md", "Markdown", "text/markdown", ["pdf", "docx", "txt", "html"]),
  make("Documents", "html", "Web page", "text/html", ["pdf", "docx", "txt", "md"]),

  make("Spreadsheets", "xlsx", "Excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ["csv", "pdf", "tsv", "json", "html"]),
  make("Spreadsheets", "csv", "CSV", "text/csv", ["xlsx", "pdf", "tsv", "json", "html"]),
  make("Spreadsheets", "tsv", "TSV", "text/tab-separated-values", ["xlsx", "csv", "pdf", "json", "html"]),
  make("Spreadsheets", "json", "JSON", "application/json", ["xlsx", "csv", "tsv", "pdf", "html"]),

  make("Audio", "mp3", "MP3", "audio/mpeg", AUDIO_OUT),
  make("Audio", "m4a", "M4A", "audio/mp4", AUDIO_OUT),
  make("Audio", "wav", "WAV", "audio/wav", AUDIO_OUT),
  make("Audio", "ogg", "OGG", "audio/ogg", AUDIO_OUT),
  make("Audio", "flac", "FLAC", "audio/flac", AUDIO_OUT),

  make("Video", "mp4", "MP4", "video/mp4", ["mp3", "m4a", "wav", "gif"]),
  make("Video", "mov", "MOV (iPhone)", "video/quicktime", ["mp4", "mp3", "m4a", "wav", "gif"]),
  make("Video", "webm", "WEBM", "video/webm", ["mp4", "mp3", "m4a", "wav", "gif"]),
];

// Only ever offered as a result: several files wrapped into one.
export const ZIP_MIME = "application/zip";

const BY_EXT = new Map(FORMATS.map((f) => [f.ext, f]));

const ALIASES: Record<string, string> = {
  jpeg: "jpg",
  jpe: "jpg",
  tif: "tiff",
  heif: "heic",
  htm: "html",
  markdown: "md",
  text: "txt",
  word: "docx",
  doc: "docx",
  excel: "xlsx",
  spreadsheet: "xlsx",
};

export function formatFor(word: string): Format | undefined {
  const key = word.toLowerCase().replace(/^\./, "");
  return BY_EXT.get(ALIASES[key] ?? key);
}

export const extensionOf = (name: string) => /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? "";

function isText(data: Buffer): boolean {
  const sample = data.subarray(0, 4000);
  if (sample.includes(0)) return false;
  // A multi-byte character can be cut at the end of the sample.
  return (new TextDecoder("utf-8").decode(sample).match(/\uFFFD/g)?.length ?? 0) <= 1;
}

// What a file really is. The contents win over the name, since phones and
// chat apps often rename things.
export function detectFormat(name: string, data: Buffer): Format | undefined {
  const head = data.subarray(0, 16);
  const ascii = head.toString("latin1");
  const named = formatFor(extensionOf(name))?.ext;
  const pick = (ext: string) => BY_EXT.get(ext);
  if (ascii.startsWith("%PDF")) return pick("pdf");
  if (ascii.startsWith("\x89PNG")) return pick("png");
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return pick("jpg");
  if (ascii.startsWith("GIF8")) return pick("gif");
  if (ascii.startsWith("II*\0") || ascii.startsWith("MM\0*")) return pick("tiff");
  if (ascii.startsWith("RIFF")) return ascii.slice(8, 12) === "WEBP" ? pick("webp") : ascii.slice(8, 12) === "WAVE" ? pick("wav") : undefined;
  if (ascii.startsWith("OggS")) return pick("ogg");
  if (ascii.startsWith("fLaC")) return pick("flac");
  if (ascii.startsWith("ID3") || (head[0] === 0xff && (head[1] & 0xe6) === 0xe2)) return pick("mp3");
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return pick("webm");
  if (ascii.slice(4, 8) === "ftyp") {
    const brand = ascii.slice(8, 12);
    if (/^(heic|heix|hevc|mif1|msf1)/.test(brand)) return pick("heic");
    if (/^avi[fs]/.test(brand)) return pick("avif");
    if (brand.startsWith("M4A")) return pick("m4a");
    if (brand.startsWith("qt")) return pick("mov");
    return named === "m4a" || named === "mov" ? pick(named) : pick("mp4");
  }
  if (ascii.startsWith("PK")) return named === "docx" || named === "xlsx" ? pick(named) : undefined;
  if (!isText(data)) return undefined;
  if (named && ["svg", "md", "html", "csv", "tsv", "json", "txt"].includes(named)) return pick(named);
  // Any other plain text (code, logs and so on) is still readable.
  return pick("txt");
}
