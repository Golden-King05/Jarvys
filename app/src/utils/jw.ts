// Links into Watchtower ONLINE LIBRARY, and the books of the Bible.
import { fromDay, isoWeek } from "./when";

const WOL = "https://wol.jw.org/en/wol";

export const dailyTextUrl = (day: string) => {
  const d = fromDay(day);
  return `${WOL}/dt/r1/lp-e/${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
};

export const meetingsUrl = (day: string) => {
  const { year, week } = isoWeek(day);
  return `${WOL}/meetings/r1/lp-e/${year}/${week}`;
};

export const chapterUrl = (book: number, chapter: number) => `${WOL}/b/r1/lp-e/nwtsty/${book}/${chapter}`;

const LIST =
  "Genesis 50,Exodus 40,Leviticus 27,Numbers 36,Deuteronomy 34,Joshua 24,Judges 21,Ruth 4,1 Samuel 31,2 Samuel 24," +
  "1 Kings 22,2 Kings 25,1 Chronicles 29,2 Chronicles 36,Ezra 10,Nehemiah 13,Esther 10,Job 42,Psalms 150,Proverbs 31," +
  "Ecclesiastes 12,Song of Solomon 8,Isaiah 66,Jeremiah 52,Lamentations 5,Ezekiel 48,Daniel 12,Hosea 14,Joel 3,Amos 9," +
  "Obadiah 1,Jonah 4,Micah 7,Nahum 3,Habakkuk 3,Zephaniah 3,Haggai 2,Zechariah 14,Malachi 4," +
  "Matthew 28,Mark 16,Luke 24,John 21,Acts 28,Romans 16,1 Corinthians 16,2 Corinthians 13,Galatians 6,Ephesians 6," +
  "Philippians 4,Colossians 4,1 Thessalonians 5,2 Thessalonians 3,1 Timothy 6,2 Timothy 4,Titus 3,Philemon 1,Hebrews 13,James 5," +
  "1 Peter 5,2 Peter 3,1 John 5,2 John 1,3 John 1,Jude 1,Revelation 22";

export const BOOKS = LIST.split(",").map((entry, i) => {
  const at = entry.lastIndexOf(" ");
  return { number: i + 1, name: entry.slice(0, at), chapters: Number(entry.slice(at + 1)) };
});

export const TOTAL_CHAPTERS = BOOKS.reduce((n, b) => n + b.chapters, 0);

export interface Reading {
  read: Record<string, number[]>;
  last: { book: number; chapter: number } | null;
}

export const chaptersRead = (reading: Reading) => BOOKS.reduce((n, b) => n + (reading.read[b.number]?.length ?? 0), 0);

// The first unread chapter after the last one marked, wrapping round at the end.
export function nextChapter(reading: Reading): { book: number; chapter: number } | null {
  const all = BOOKS.flatMap((b) => Array.from({ length: b.chapters }, (_, i) => ({ book: b.number, chapter: i + 1 })));
  const last = reading.last;
  const from = last ? all.findIndex((c) => c.book === last.book && c.chapter === last.chapter) + 1 : 0;
  const order = [...all.slice(from), ...all.slice(0, from)];
  return order.find((c) => !reading.read[c.book]?.includes(c.chapter)) ?? null;
}

// A link straight to a saved scripture such as "John 3:16" or "1 Peter 5:6-7".
export function referenceUrl(reference: string): string | null {
  const found = /^(.*?)\s+(\d{1,3}):(\d{1,3})/.exec(reference);
  if (!found) return null;
  const name = found[1].toLowerCase();
  const book = BOOKS.find((b) => b.name.toLowerCase() === name);
  if (!book) return null;
  const [, , chapter, verse] = found;
  return `${chapterUrl(book.number, Number(chapter))}#study=discover&v=${book.number}:${Number(chapter)}:${Number(verse)}`;
}
