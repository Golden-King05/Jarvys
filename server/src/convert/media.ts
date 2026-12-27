// Sound and video, through the bundled ffmpeg.
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);

const MAX_OUTPUT_BYTES = 60 * 1024 * 1024;
const TIMEOUT_MS = 8 * 60_000;

// The input type is always stated, so ffmpeg never guesses: a disguised
// playlist file could otherwise make it open other files on the server.
const DEMUXER: Record<string, string> = { mp3: "mp3", wav: "wav", m4a: "mov", mp4: "mov", mov: "mov", ogg: "ogg", flac: "flac", webm: "matroska" };

const OUTPUT: Record<string, string[]> = {
  mp3: ["-vn", "-c:a", "libmp3lame", "-q:a", "2"],
  wav: ["-vn", "-c:a", "pcm_s16le"],
  m4a: ["-vn", "-c:a", "aac", "-b:a", "192k"],
  ogg: ["-vn", "-c:a", "libvorbis", "-q:a", "5"],
  flac: ["-vn", "-c:a", "flac"],
  // Settings chosen to stay within a small server's memory.
  mp4: ["-c:v", "libx264", "-preset", "superfast", "-x264-params", "rc-lookahead=10:ref=1:sync-lookahead=0", "-pix_fmt", "yuv420p", "-vf", "scale='min(1280,iw)':-2", "-c:a", "aac", "-movflags", "+faststart"],
  gif: ["-an", "-t", "20", "-vf", "fps=10,scale='min(480,iw)':-1:flags=lanczos"],
};

export async function convertMedia(data: Buffer, from: string, to: string): Promise<Buffer> {
  const ffmpeg = (require("@ffmpeg-installer/ffmpeg") as { path: string }).path;
  const dir = await mkdtemp(path.join(os.tmpdir(), "convert-"));
  try {
    const input = path.join(dir, "input");
    const output = path.join(dir, `output.${to}`);
    await writeFile(input, data);
    const args = ["-hide_banner", "-loglevel", "error", "-nostdin", "-protocol_whitelist", "file"];
    // One thread for reading, filtering and writing: each extra one holds more video in memory.
    args.push("-threads", "1", "-filter_threads", "1", "-f", DEMUXER[from], "-i", input);
    args.push(...OUTPUT[to], "-threads", "1", "-fs", String(MAX_OUTPUT_BYTES + 1), output);
    await new Promise<void>((resolve, reject) => {
      execFile(ffmpeg, args, { timeout: TIMEOUT_MS, killSignal: "SIGKILL", maxBuffer: 1024 * 1024 }, (err, _out, errors) => {
        if (!err) return resolve();
        console.error("ffmpeg failed:", errors.slice(-600));
        reject(new Error(err.killed ? "That one took too long to convert. Try a shorter clip." : /does not contain any stream/.test(errors) ? "There's no sound in that video." : "That file couldn't be converted. It may be damaged."));
      });
    });
    if ((await stat(output)).size > MAX_OUTPUT_BYTES) throw new Error("The result would be over 60 MB. Try a shorter clip.");
    return await readFile(output);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
