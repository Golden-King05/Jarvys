// Writes the document blocks out as text, Markdown, a web page, PDF or Word.
import { createRequire } from "node:module";
import path from "node:path";
import type { Block, Run } from "./blocks.js";

const require = createRequire(import.meta.url);

const plain = (runs: Run[]) => runs.map((r) => r.text).join("");
const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function join(parts: { text: string; list?: number }[]): string {
  return parts
    .map((p, i) => (i === 0 ? "" : p.list !== undefined && parts[i - 1].list !== undefined ? "\n" : "\n\n") + p.text)
    .join("")
    .concat("\n");
}

export function toText(blocks: Block[]): string {
  return join(
    blocks.map((b) => {
      if (b.type === "heading" || b.type === "paragraph") return { text: plain(b.runs) };
      if (b.type === "item") return { text: `${"  ".repeat(b.depth)}${b.ordered ? `${b.number}.` : "-"} ${plain(b.runs)}`, list: b.list };
      if (b.type === "code") return { text: b.text };
      if (b.type === "table") return { text: b.rows.map((r) => r.join("\t")).join("\n") };
      if (b.type === "rule") return { text: "----------" };
      if (b.type === "image") return { text: "[picture]" };
      return { text: "" };
    }).filter((p) => p.text)
  );
}

function markdownRuns(runs: Run[]): string {
  return runs
    .map((r) => {
      const [, before, text, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(r.text)!;
      if (!text) return r.text;
      let out = r.code ? `\`${text}\`` : text.replace(/([\\`*_[\]])/g, "\\$1");
      if (r.bold) out = `**${out}**`;
      if (r.italic) out = `*${out}*`;
      if (r.link) out = `[${out}](${r.link.replace(/\)/g, "%29")})`;
      return before + out + after;
    })
    .join("");
}

export function toMarkdown(blocks: Block[]): string {
  return join(
    blocks.map((b) => {
      if (b.type === "heading") return { text: `${"#".repeat(b.level)} ${markdownRuns(b.runs)}` };
      if (b.type === "paragraph") {
        const text = markdownRuns(b.runs).replace(/\n/g, "  \n");
        return { text: b.quote ? text.replace(/^/gm, "> ") : text };
      }
      if (b.type === "item") return { text: `${"   ".repeat(b.depth)}${b.ordered ? `${b.number}.` : "-"} ${markdownRuns(b.runs)}`, list: b.list };
      if (b.type === "code") return { text: "```\n" + b.text + "\n```" };
      if (b.type === "table") {
        const width = Math.max(...b.rows.map((r) => r.length));
        const line = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => (r[i] ?? "").replace(/\|/g, "\\|")).join(" | ")} |`;
        return { text: [line(b.rows[0]), line(Array(width).fill("---")), ...b.rows.slice(1).map(line)].join("\n") };
      }
      if (b.type === "rule" || b.type === "pagebreak") return { text: "---" };
      return { text: "*[picture]*" };
    })
  );
}

function htmlRuns(runs: Run[]): string {
  return runs
    .map((r) => {
      let out = escapeHtml(r.text).replace(/\n/g, "<br>");
      if (r.code) out = `<code>${out}</code>`;
      if (r.bold) out = `<strong>${out}</strong>`;
      if (r.italic) out = `<em>${out}</em>`;
      if (r.link) out = `<a href="${escapeHtml(r.link)}">${out}</a>`;
      return out;
    })
    .join("");
}

export function toHtml(blocks: Block[], title: string): string {
  const body: string[] = [];
  const open: string[] = [];
  const closeTo = (depth: number) => {
    while (open.length > depth) body.push(`</${open.pop()}>`);
  };
  for (const b of blocks) {
    if (b.type === "item") {
      const tag = b.ordered ? "ol" : "ul";
      closeTo(b.depth + 1);
      if (open.length === b.depth + 1 && open[b.depth] !== tag) closeTo(b.depth);
      while (open.length < b.depth + 1) {
        open.push(tag);
        body.push(`<${tag}>`);
      }
      body.push(`<li>${htmlRuns(b.runs)}</li>`);
      continue;
    }
    closeTo(0);
    if (b.type === "heading") body.push(`<h${b.level}>${htmlRuns(b.runs)}</h${b.level}>`);
    else if (b.type === "paragraph") body.push(b.quote ? `<blockquote><p>${htmlRuns(b.runs)}</p></blockquote>` : `<p>${htmlRuns(b.runs)}</p>`);
    else if (b.type === "code") body.push(`<pre><code>${escapeHtml(b.text)}</code></pre>`);
    else if (b.type === "table")
      body.push(`<table>${b.rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join("")}</tr>`).join("\n")}</table>`);
    else if (b.type === "image") body.push(`<img alt="" src="data:image/${b.kind === "png" ? "png" : "jpeg"};base64,${b.data.toString("base64")}">`);
    else body.push("<hr>");
  }
  closeTo(0);
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>body{font-family:sans-serif;max-width:46em;margin:2em auto;padding:0 1em;line-height:1.5}table{border-collapse:collapse}td{border:1px solid #bbb;padding:4px 8px}img{max-width:100%}</style>
</head>
<body>
${body.join("\n")}
</body>
</html>
`;
}

export async function toPdf(blocks: Block[]): Promise<Buffer> {
  const { default: PDFDocument } = await import("pdfkit");
  const fontDir = path.join(path.dirname(require.resolve("dejavu-fonts-ttf/package.json")), "ttf");
  const wide = blocks.some((b) => b.type === "table" && b.rows.some((r) => r.length > 6));
  const doc = new PDFDocument({ size: "LETTER", layout: wide ? "landscape" : "portrait", margin: 54 });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  // These carry far more alphabets (Greek, Hebrew, Cyrillic) than the built-in PDF fonts.
  const fonts = { r: "DejaVuSans", b: "DejaVuSans-Bold", i: "DejaVuSans-Oblique", bi: "DejaVuSans-BoldOblique", m: "DejaVuSansMono" };
  for (const [key, file] of Object.entries(fonts)) doc.registerFont(key, path.join(fontDir, `${file}.ttf`));

  const width = () => doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const bottom = () => doc.page.height - doc.page.margins.bottom;

  const write = (runs: Run[], size: number, options: { indent?: number; bold?: boolean; prefix?: string } = {}) => {
    const x = doc.page.margins.left + (options.indent ?? 0);
    const all = options.prefix ? [{ text: options.prefix }, ...runs] : runs;
    all.forEach((r, i) => {
      const bold = r.bold || options.bold;
      doc.font(r.code ? "m" : bold && r.italic ? "bi" : bold ? "b" : r.italic ? "i" : "r").fontSize(size);
      doc.fillColor(r.link ? "#1a5fb4" : "#111");
      const opts = {
        width: width() - (options.indent ?? 0),
        continued: i < all.length - 1,
        link: r.link ?? null,
        underline: Boolean(r.link),
        lineGap: 2,
      };
      if (i === 0) doc.text(r.text, x, doc.y, opts);
      else doc.text(r.text, opts);
    });
    doc.fillColor("#111");
  };

  const table = (rows: string[][]) => {
    const columns = Math.max(1, ...rows.map((r) => r.length));
    const size = columns > 10 ? 6 : columns > 6 ? 8 : 9.5;
    const column = width() / columns;
    for (const [index, row] of rows.entries()) {
      doc.font(index === 0 ? "b" : "r").fontSize(size);
      const cells = Array.from({ length: columns }, (_, i) => (row[i] ?? "").slice(0, 600));
      const height = Math.min(bottom() - doc.page.margins.top, Math.max(...cells.map((c) => doc.heightOfString(c || " ", { width: column - 8 }))) + 8);
      if (doc.y + height > bottom()) doc.addPage();
      const top = doc.y;
      cells.forEach((cell, i) => {
        const x = doc.page.margins.left + i * column;
        doc.rect(x, top, column, height).lineWidth(0.5).strokeColor("#bbb").stroke();
        doc.text(cell, x + 4, top + 4, { width: column - 8, height: height - 4, ellipsis: true });
      });
      doc.x = doc.page.margins.left;
      doc.y = top + height;
    }
  };

  blocks.forEach((b, index) => {
    if (b.type === "heading") {
      const size = [20, 17, 14.5, 13, 12, 11.5][b.level - 1];
      if (index > 0) doc.moveDown(0.6);
      write(b.runs, size, { bold: true });
      doc.moveDown(0.35);
    } else if (b.type === "paragraph") {
      write(b.runs, 11, b.quote ? { indent: 24 } : {});
      doc.moveDown(0.6);
    } else if (b.type === "item") {
      write(b.runs, 11, { indent: 14 + b.depth * 18, prefix: b.ordered ? `${b.number}.  ` : "•  " });
      const next = blocks[index + 1];
      doc.moveDown(next?.type === "item" ? 0.15 : 0.6);
    } else if (b.type === "code") {
      write([{ text: b.text || " ", code: true }], 9, { indent: 12 });
      doc.moveDown(0.6);
    } else if (b.type === "table") {
      table(b.rows);
      doc.moveDown(0.8);
    } else if (b.type === "image") {
      const image = (doc as unknown as { openImage(data: Buffer): { width: number; height: number } }).openImage(b.data);
      const scale = Math.min(1, width() / image.width, (bottom() - doc.page.margins.top) / image.height);
      if (doc.y + image.height * scale > bottom()) doc.addPage();
      const top = doc.y;
      doc.image(b.data, doc.page.margins.left, top, { width: image.width * scale });
      doc.x = doc.page.margins.left;
      doc.y = top + image.height * scale + 8;
    } else if (b.type === "rule") {
      doc.moveTo(doc.page.margins.left, doc.y).lineTo(doc.page.margins.left + width(), doc.y).lineWidth(0.5).strokeColor("#999").stroke();
      doc.moveDown(0.8);
    } else if (index < blocks.length - 1) doc.addPage();
  });
  doc.end();
  return done;
}

export async function toDocx(blocks: Block[]): Promise<Buffer> {
  const d = await import("docx");
  const sharp = (await import("sharp")).default;
  const runs = (list: Run[]) =>
    list.flatMap((r) =>
      r.text.split("\n").map((line, i) => {
        const run = new d.TextRun({
          text: line,
          bold: r.bold,
          italics: r.italic,
          font: r.code ? "Consolas" : undefined,
          style: r.link ? "Hyperlink" : undefined,
          break: i > 0 ? 1 : undefined,
        });
        return r.link ? new d.ExternalHyperlink({ link: r.link, children: [run] }) : run;
      })
    );
  const headings = [d.HeadingLevel.HEADING_1, d.HeadingLevel.HEADING_2, d.HeadingLevel.HEADING_3, d.HeadingLevel.HEADING_4, d.HeadingLevel.HEADING_5, d.HeadingLevel.HEADING_6];
  const children: (InstanceType<typeof d.Paragraph> | InstanceType<typeof d.Table>)[] = [];
  for (const b of blocks) {
    if (b.type === "heading") children.push(new d.Paragraph({ heading: headings[b.level - 1], children: runs(b.runs) }));
    else if (b.type === "paragraph") children.push(new d.Paragraph({ children: runs(b.runs), indent: b.quote ? { left: 500 } : undefined, spacing: { after: 160 } }));
    else if (b.type === "item")
      children.push(
        new d.Paragraph({
          children: runs(b.runs),
          ...(b.ordered ? { numbering: { reference: "numbers", level: b.depth, instance: b.list } } : { bullet: { level: b.depth } }),
        })
      );
    else if (b.type === "code") children.push(new d.Paragraph({ children: runs([{ text: b.text, code: true }]) }));
    else if (b.type === "table") {
      const columns = Math.max(1, ...b.rows.map((r) => r.length));
      children.push(
        new d.Table({
          width: { size: 100, type: d.WidthType.PERCENTAGE },
          rows: b.rows.map(
            (r) => new d.TableRow({ children: Array.from({ length: columns }, (_, i) => new d.TableCell({ children: [new d.Paragraph(r[i] ?? "")] })) })
          ),
        })
      );
      children.push(new d.Paragraph(""));
    } else if (b.type === "image") {
      const { width = 1, height = 1 } = await sharp(b.data).metadata();
      const scale = Math.min(1, 600 / width, 800 / height);
      children.push(
        new d.Paragraph({
          children: [new d.ImageRun({ type: b.kind, data: b.data, transformation: { width: Math.round(width * scale), height: Math.round(height * scale) } })],
        })
      );
    } else if (b.type === "pagebreak") children.push(new d.Paragraph({ children: [new d.PageBreak()] }));
    else children.push(new d.Paragraph({ border: { bottom: { style: d.BorderStyle.SINGLE, size: 6, color: "999999" } } }));
  }
  const doc = new d.Document({
    numbering: {
      config: [
        {
          reference: "numbers",
          levels: [0, 1, 2, 3].map((level) => ({
            level,
            format: d.LevelFormat.DECIMAL,
            text: `%${level + 1}.`,
            alignment: d.AlignmentType.START,
            style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
          })),
        },
      ],
    },
    sections: [{ children }],
  });
  return d.Packer.toBuffer(doc);
}
