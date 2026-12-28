// Reading a web page the user links to, so it can be summed up or asked about.
import { fetchPublicPage } from "./publicFetch.js";

const MAX_CHARS = 12_000;
const LINK = /https?:\/\/[^\s<>"'()]+[^\s<>"'().,;:!?\]]/i;
const WANTS = /\b(summari[sz]e|summary|sum up|read|what|explain|tell me|about|says?|saying|check|key points|translate|article|page)\b/i;
const REFERS = /\b(?:the|that|this) (?:page|article|link|site|story)\b/i;

export const linkIn = (text: string) => LINK.exec(text)?.[0] ?? null;

// The address to read for this message, if it is asking about one. A follow-up
// ("what does the article say about…") goes back to the last link.
export function linkToRead(message: string, previousUserMessage = ""): string | null {
  const here = linkIn(message);
  if (here) return message.replace(here, "").trim() === "" || WANTS.test(message.replace(here, "")) ? here : null;
  return REFERS.test(message) ? linkIn(previousUserMessage) : null;
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—", ndash: "–", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };
const decode = (text: string) =>
  text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] !== "#") return NAMED[name.toLowerCase()] ?? whole;
    const code = name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

// Just the words of a page.
export function pageText(html: string): { title: string; text: string } {
  const title = decode(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  let body = html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|noscript|svg|template|head|nav|footer|form|select)\b[\s\S]*?<\/\1\s*>/gi, " ");
  // Prefer the article itself over the menus round it.
  const main = /<(article|main)\b[^>]*>([\s\S]*)<\/\1\s*>/i.exec(body)?.[2];
  if (main && main.length > 600) body = main;
  const text = decode(body.replace(/<\/(p|div|h\d|li|tr|section|blockquote)\s*>|<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, " "))
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n[\s]*/g, "\n")
    .trim();
  return { title, text };
}

export async function readPage(url: string): Promise<{ title: string; text: string; cut: boolean } | { error: string }> {
  try {
    const res = await fetchPublicPage(url, "Mozilla/5.0 (compatible; personal-assistant link reader)", { maxBytes: 2_000_000 });
    if (res.status >= 400) return { error: `That page didn't open (error ${res.status}).` };
    if (res.text.startsWith("%PDF")) return { error: "That link is a PDF. Download it and attach it here with the paperclip, and I'll read it." };
    // Pictures and other files come out as mostly unreadable characters.
    const odd = (res.text.slice(0, 2000).match(/[\u0000-\u0008\u000e-\u001f\ufffd]/g) ?? []).length;
    if (odd > 20) return { error: "That link isn't a page of text." };
    const { title, text } = pageText(res.text);
    if (text.length < 80) return { error: "I couldn't find any words on that page. It may only work in a browser." };
    return { title, text: text.slice(0, MAX_CHARS), cut: text.length > MAX_CHARS };
  } catch (err) {
    return { error: `I couldn't open that link: ${err instanceof Error ? err.message : "network error"}.` };
  }
}
