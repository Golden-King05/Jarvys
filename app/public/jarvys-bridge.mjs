// Jarvys bridge: lets Jarvys use the AI running on this computer.
//
//   node jarvys-bridge.mjs --code jvb_your_code      (first time)
//   node jarvys-bridge.mjs                           (after that)
//
// It only calls out: nothing on your computer or network is opened to the
// internet. It asks Jarvys for your questions, gives them to your AI, and
// sends the answers back. Needs Node 18 or newer and nothing else.
//
// Options:
//   --code CODE     your connection code, from Jarvys: Settings, Your own AI
//   --ai URL        your AI's OpenAI-style address. Found by itself for
//                   Ollama, LM Studio and llama.cpp.
//   --key KEY       a key for your AI, if it asks for one
//   --model NAME    use this model unless Jarvys picks another
//   --forget        remove the saved code and stop

import { chmodSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SAVED = join(dirname(fileURLToPath(import.meta.url)), "jarvys-bridge.json");
const USUAL = ["http://localhost:11434/v1", "http://localhost:1234/v1", "http://localhost:8080/v1"];

const say = (text) => console.log(`${new Date().toLocaleTimeString()}  ${text}`);
const stop = (text) => {
  console.error(text);
  process.exit(1);
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

if (typeof fetch !== "function") stop("This needs Node 18 or newer. Get it from https://nodejs.org");

const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const found = /^--([a-z]+)(?:=(.*))?$/.exec(process.argv[i]);
  if (!found) stop(`I don't understand "${process.argv[i]}".`);
  args[found[1]] = found[2] ?? (process.argv[i + 1]?.startsWith("--") ? "" : process.argv[++i]) ?? "";
}

if ("forget" in args) {
  rmSync(SAVED, { force: true });
  console.log("Forgotten.");
  process.exit(0);
}

let saved = {};
try {
  saved = JSON.parse(readFileSync(SAVED, "utf8"));
} catch {
  // first run
}
const config = {
  code: args.code || saved.code,
  server: (args.server || saved.server || "https://jarvys-server-14df.onrender.com").replace(/\/+$/, ""),
  ai: (args.ai || saved.ai || "").replace(/\/+$/, ""),
  key: args.key || saved.key || "",
  model: args.model || saved.model || "",
};
if (!config.code) stop("Add your connection code: node jarvys-bridge.mjs --code jvb_…\nMake one in Jarvys under Settings, Your own AI.");
// The code must never travel unprotected.
if (!/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(`${config.server}/`)) stop("The Jarvys address has to start with https://");

const aiHeaders = () => ({ "Content-Type": "application/json", ...(config.key ? { Authorization: `Bearer ${config.key}` } : {}) });

async function listModels(address) {
  const res = await fetch(`${address}/models`, { headers: aiHeaders(), signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`${res.status}`);
  const data = await res.json();
  return (data.data ?? []).map((m) => m.id).filter(Boolean);
}

async function findAi() {
  for (const address of config.ai ? [config.ai] : USUAL) {
    try {
      return { address, models: await listModels(address) };
    } catch {
      // try the next one
    }
  }
  return null;
}

async function jarvys(path, body) {
  const res = await fetch(`${config.server}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.code}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(90_000),
  });
  if (res.status === 401) stop("That connection code no longer works. Make a new one in Jarvys under Settings, Your own AI.");
  if (!res.ok) throw new Error(`Jarvys answered ${res.status}`);
  return res.status === 204 ? null : res.json();
}

let models = [];

async function answer(job, chosen) {
  const model = [chosen, config.model, models[0]].find(Boolean);
  const started = Date.now();
  say(`Question received. Asking ${model || "your AI"}…`);
  try {
    const res = await fetch(`${ai}/chat/completions`, {
      method: "POST",
      headers: aiHeaders(),
      body: JSON.stringify({ ...job.request, model, stream: false }),
      signal: AbortSignal.timeout(230_000),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${res.status}: ${text.slice(0, 500)}`);
    await jarvys("/bridge/result", { id: job.id, data: JSON.parse(text) });
    say(`Answered in ${Math.round((Date.now() - started) / 1000)}s.`);
  } catch (err) {
    say(`Your AI couldn't answer: ${err.message}`);
    await jarvys("/bridge/result", { id: job.id, error: String(err.message).slice(0, 1500) }).catch(() => {});
  }
}

const found = await findAi();
if (!found) {
  stop(
    config.ai
      ? `No AI answered at ${config.ai}. Is it running?`
      : "I couldn't find an AI on this computer. Start Ollama or LM Studio's server, or give its address with --ai."
  );
}
const ai = found.address;
models = found.models;
config.ai = args.ai || saved.ai ? config.ai : "";

writeFileSync(SAVED, JSON.stringify(config, null, 2), { mode: 0o600 });
try {
  chmodSync(SAVED, 0o600);
} catch {
  // not every system has this
}

say(`Found your AI at ${ai} with ${models.length} model${models.length === 1 ? "" : "s"}${models.length ? `: ${models.slice(0, 5).join(", ")}` : ""}.`);
say("Connecting to Jarvys (the first time can take a minute)…");

let connected = false;
let announce = true;
let failures = 0;
let listedAt = Date.now();

for (;;) {
  try {
    // Now and then, notice newly installed models.
    if (Date.now() - listedAt > 120_000) {
      listedAt = Date.now();
      const latest = await listModels(ai).catch(() => models);
      announce ||= latest.join() !== models.join();
      models = latest;
    }
    const { job, model } = await jarvys("/bridge/poll", announce ? { models } : {});
    announce = false;
    failures = 0;
    if (!connected) say("Connected. Leave this window open; close it to disconnect.");
    connected = true;
    // Keep checking in while the model is thinking.
    if (job) void answer(job, model);
  } catch (err) {
    failures++;
    if (connected) say(`Lost the connection (${err.message}). Trying again…`);
    connected = false;
    announce = true;
    await wait(Math.min(30_000, 2000 * failures));
  }
}
