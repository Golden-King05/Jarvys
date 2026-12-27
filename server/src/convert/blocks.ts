// The documents converter's middle step: every document is read into these
// blocks, and every kind of output is written from them.
import { parse, NodeType, type HTMLElement, type Node } from "node-html-parser";

export interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
  link?: string;
}

export type Block =
  | { type: "heading"; level: number; runs: Run[] }
  | { type: "paragraph"; runs: Run[]; quote?: boolean }
  | { type: "item"; ordered: boolean; number: number; depth: number; list: number; runs: Run[] }
  | { type: "code"; text: string }
  | { type: "table"; rows: string[][] }
  | { type: "image"; data: Buffer; kind: "png" | "jpg" }
  | { type: "rule" }
  | { type: "pagebreak" };

export function blocksFromText(text: string): Block[] {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "")
    .split(/\n{2,}/)
    .filter((p) => p.trim())
    .map((p) => ({ type: "paragraph", runs: [{ text: p.replace(/\n+$/, "") }] }));
}

const BLOCK_TAGS = new Set("address article aside body dd details div dl dt fieldset figcaption figure footer form header html main nav section summary caption".split(" "));
const SKIP_TAGS = new Set("script style head template noscript iframe object embed".split(" "));

// Pictures are only taken from inside the file: nothing is ever fetched.
function embeddedImage(src: string): Block | null {
  const found = /^data:image\/(png|jpe?g);base64,([A-Za-z0-9+/=\s]+)$/.exec(src);
  return found ? { type: "image", data: Buffer.from(found[2], "base64"), kind: found[1] === "png" ? "png" : "jpg" } : null;
}

export function blocksFromHtml(html: string): Block[] {
  const root = parse(html, { comment: false, blockTextElements: { script: false, style: false, pre: true } });
  const blocks: Block[] = [];
  let runs: Run[] = [];
  let lists = 0;

  const tidy = (list: Run[]): Run[] => {
    const out = list.filter((r) => r.text);
    if (out.length) {
      out[0] = { ...out[0], text: out[0].text.replace(/^\s+/, "") };
      out[out.length - 1] = { ...out[out.length - 1], text: out[out.length - 1].text.replace(/\s+$/, "") };
    }
    return out.filter((r) => r.text);
  };
  const flush = (make: (r: Run[]) => Block = (r) => ({ type: "paragraph", runs: r })) => {
    const done = tidy(runs);
    runs = [];
    if (done.length) blocks.push(make(done));
  };

  interface Context {
    style: Omit<Run, "text">;
    quote: boolean;
    depth: number;
  }

  function walk(node: Node, ctx: Context) {
    if (node.nodeType === NodeType.TEXT_NODE) {
      const text = node.text.replace(/\s+/g, " ");
      if (text && !(text === " " && runs.length === 0)) runs.push({ ...ctx.style, text });
      return;
    }
    if (node.nodeType !== NodeType.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = (el.rawTagName || "").toLowerCase();
    const children = (next: Context = ctx) => el.childNodes.forEach((child) => walk(child, next));
    const styled = (extra: Omit<Run, "text">) => children({ ...ctx, style: { ...ctx.style, ...extra } });
    if (SKIP_TAGS.has(tag)) return;
    const paragraph = (r: Run[]): Block => ({ type: "paragraph", runs: r, quote: ctx.quote });

    if (/^h[1-6]$/.test(tag)) {
      flush(paragraph);
      children();
      flush((r) => ({ type: "heading", level: Number(tag[1]), runs: r }));
    } else if (tag === "p") {
      flush(paragraph);
      children();
      flush(paragraph);
    } else if (tag === "br") {
      runs.push({ ...ctx.style, text: "\n" });
    } else if (tag === "hr") {
      flush(paragraph);
      blocks.push({ type: "rule" });
    } else if (tag === "img") {
      const image = embeddedImage(el.getAttribute("src") ?? "");
      if (image) {
        flush(paragraph);
        blocks.push(image);
      } else if (el.getAttribute("alt")) runs.push({ ...ctx.style, text: `[picture: ${el.getAttribute("alt")}]` });
    } else if (tag === "pre") {
      flush(paragraph);
      const inner = parse(el.innerHTML).text;
      blocks.push({ type: "code", text: inner.replace(/^\n|\n$/g, "") });
    } else if (tag === "ul" || tag === "ol") {
      flush(paragraph);
      const list = ++lists;
      let number = Number(el.getAttribute("start") ?? 1) - 1;
      for (const child of el.childNodes) {
        const li = child as HTMLElement;
        if ((li.rawTagName || "").toLowerCase() !== "li") continue;
        number++;
        const item = (r: Run[]): Block => ({ type: "item", ordered: tag === "ol", number, depth: ctx.depth, list, runs: r });
        for (const part of li.childNodes) {
          const name = ((part as HTMLElement).rawTagName || "").toLowerCase();
          if (name === "ul" || name === "ol") {
            flush(item);
            walk(part, { ...ctx, depth: Math.min(ctx.depth + 1, 3) });
          } else if (name === "p") (part as HTMLElement).childNodes.forEach((n) => walk(n, ctx));
          else walk(part, ctx);
        }
        flush(item);
      }
    } else if (tag === "table") {
      flush(paragraph);
      const rows = el
        .querySelectorAll("tr")
        .map((tr) => tr.childNodes.filter((c) => /^t[dh]$/i.test((c as HTMLElement).rawTagName || "")).map((c) => c.text.replace(/\s+/g, " ").trim()));
      if (rows.length) blocks.push({ type: "table", rows });
    } else if (tag === "blockquote") {
      flush(paragraph);
      children({ ...ctx, quote: true });
      flush((r) => ({ type: "paragraph", runs: r, quote: true }));
    } else if (tag === "strong" || tag === "b") styled({ bold: true });
    else if (tag === "em" || tag === "i") styled({ italic: true });
    else if (tag === "code") styled({ code: true });
    else if (tag === "a") {
      const href = el.getAttribute("href") ?? "";
      styled(/^(https?:|mailto:)/i.test(href) ? { link: href } : {});
    } else if (BLOCK_TAGS.has(tag)) {
      flush(paragraph);
      children();
      flush(paragraph);
    } else children();
  }

  walk(root, { style: {}, quote: false, depth: 0 });
  flush();
  return blocks;
}
