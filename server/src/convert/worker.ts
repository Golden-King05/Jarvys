// Does one conversion and exits, so all the memory it used goes back to the
// server. Started by isolate.ts.
import { readFile, writeFile } from "node:fs/promises";
import { ConvertError, convertFile, picturesAsOnePdf } from "./index.js";

export interface Job {
  files: { name: string; path: string }[];
  // null means: put all these pictures into one PDF.
  to: string | null;
  output: string;
}

export type Reply = { ok: true; name: string; mime: string } | { ok: false; error: string | null };

process.once("message", async (job: Job) => {
  let reply: Reply;
  try {
    const files = await Promise.all(job.files.map(async (f) => ({ name: f.name, data: await readFile(f.path) })));
    const out = job.to === null ? await picturesAsOnePdf(files) : await convertFile(files[0], job.to);
    await writeFile(job.output, out.data);
    reply = { ok: true, name: out.name, mime: out.mime };
  } catch (err) {
    if (!(err instanceof ConvertError)) console.error("Conversion failed:", err);
    reply = { ok: false, error: err instanceof ConvertError ? err.message : null };
  }
  process.send!(reply, () => process.exit(0));
});
