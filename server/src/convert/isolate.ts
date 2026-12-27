// Runs conversions in a process of their own, one at a time. The server is
// small: without this it keeps the memory from each big file and runs out.
import { fork } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ConvertError, type Converted, type FileData } from "./index.js";
import type { Job, Reply } from "./worker.js";

const WORKER = fileURLToPath(new URL(import.meta.url.endsWith(".ts") ? "./worker.ts" : "./worker.js", import.meta.url));
const TOO_BIG = "That one was too big for the server to convert. Try a smaller file.";

let line: Promise<unknown> = Promise.resolve();
let waiting = 0;
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  if (waiting >= 3) return Promise.reject(new ConvertError("The converter is busy. Try again in a moment."));
  waiting++;
  const result = line.then(job);
  line = result.catch(() => {}).finally(() => waiting--);
  return result;
}

function run(job: Job): Promise<Reply & { ok: true }> {
  return new Promise((resolve, reject) => {
    const child = fork(WORKER, [], { execArgv: [...process.execArgv, "--max-old-space-size=300"], stdio: ["ignore", "inherit", "inherit", "ipc"] });
    // If memory does run out, lose this process rather than the whole server.
    void writeFile(`/proc/${child.pid}/oom_score_adj`, "900").catch(() => {});
    const timer = setTimeout(() => child.kill("SIGKILL"), 9 * 60_000);
    let reply: Reply | undefined;
    child.on("message", (m) => (reply = m as Reply));
    child.on("error", reject);
    child.on("exit", () => {
      clearTimeout(timer);
      if (reply?.ok) resolve(reply);
      else reject(new ConvertError(reply ? (reply.error ?? "That file couldn't be converted. It may be damaged.") : TOO_BIG));
    });
    child.send(job);
  });
}

export const workFolder = () => mkdtemp(path.join(os.tmpdir(), "job-"));

// Converts a file already on disk. The result is left in `folder`.
export async function convertOnDisk(folder: string, file: { name: string; path: string }, to: string) {
  const output = path.join(folder, "output");
  const reply = await inTurn(() => run({ files: [file], to, output }));
  return { name: reply.name, mime: reply.mime, path: output };
}

async function inMemory(files: FileData[], to: string | null): Promise<Converted> {
  return inTurn(async () => {
    const folder = await workFolder();
    try {
      const onDisk = await Promise.all(
        files.map(async (f, i) => {
          const file = path.join(folder, `input-${i}`);
          await writeFile(file, f.data);
          return { name: f.name, path: file };
        })
      );
      const output = path.join(folder, "output");
      const reply = await run({ files: onDisk, to, output });
      return { name: reply.name, mime: reply.mime, data: await readFile(output) };
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });
}

export const convertApart = (file: FileData, to: string) => inMemory([file], to);
export const picturesAsOnePdfApart = (files: FileData[]) => inMemory(files, null);
