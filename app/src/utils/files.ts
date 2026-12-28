// Choosing files to send, and saving the ones that come back.
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";
import { isIOS } from "./inventoryPhoto";

export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export interface PickedFile {
  name: string;
  size: number;
  base64: string;
}

// A file for the Tools screen, kept as it is rather than turned into text.
export type RawFile = { name: string; size: number; body: Blob | Uint8Array };

const tooBig = (name: string, mb = MAX_FILE_BYTES / 1024 / 1024) => new Error(`${name} is over ${mb} MB, which is the most I can take.`);

function read(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(new Error("Couldn't read that file."));
    reader.readAsDataURL(file);
  });
}

function chooser(several: boolean): Promise<globalThis.File[]> {
  return new Promise((resolve) => {
    // No `accept` filter: iOS Safari greys out types it doesn't know.
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = several;
    input.style.display = "none";
    input.oncancel = () => {
      input.remove();
      resolve([]);
    };
    input.onchange = () => {
      const files = Array.from(input.files ?? []);
      input.remove();
      resolve(files);
    };
    document.body.appendChild(input);
    input.click();
  });
}

// Like pickFiles, for one file that may be large. The limit depends on the
// type, so the caller gives it.
export async function pickRawFile(maxMb: (name: string) => number): Promise<RawFile | null> {
  const check = (name: string, size: number) => {
    if (size > maxMb(name) * 1024 * 1024) throw tooBig(name, maxMb(name));
  };
  if (Platform.OS !== "web") {
    const picked = await File.pickFileAsync();
    if (picked.canceled) return null;
    const { name, size } = picked.result;
    check(name, size ?? 0);
    return { name, size: size ?? 0, body: await picked.result.bytes() };
  }
  const [file] = await chooser(false);
  if (!file) return null;
  check(file.name, file.size);
  return { name: file.name, size: file.size, body: file };
}

// Several large files at once, for the tools that work on the device itself.
// Also straight from a tap.
export async function pickRawFiles(several: boolean, maxMb = 100): Promise<RawFile[]> {
  if (Platform.OS !== "web") {
    const one = await pickRawFile(() => maxMb);
    return one ? [one] : [];
  }
  const files = await chooser(several);
  return files.map((file) => {
    if (file.size > maxMb * 1024 * 1024) throw tooBig(file.name, maxMb);
    return { name: file.name, size: file.size, body: file };
  });
}

export const bytesOf = async (file: RawFile): Promise<Uint8Array> => (file.body instanceof Uint8Array ? file.body : new Uint8Array(await file.body.arrayBuffer()));

// Must be called straight from a tap, or Safari won't open the chooser.
export function pickFiles(several = false): Promise<PickedFile[]> {
  if (Platform.OS !== "web") {
    return File.pickFileAsync().then(async (picked) => {
      if (picked.canceled) return [];
      const { name, size } = picked.result;
      if ((size ?? 0) > MAX_FILE_BYTES) throw tooBig(name);
      return [{ name, size: size ?? 0, base64: await picked.result.base64() }];
    });
  }
  return chooser(several).then(async (files) => {
    const out: PickedFile[] = [];
    for (const f of files) {
      if (f.size > MAX_FILE_BYTES) throw tooBig(f.name);
      out.push({ name: f.name, size: f.size, base64: await read(f) });
    }
    return out;
  });
}

export type SavableFile = { name: string; mime: string } & ({ dataBase64: string } | { blob: Blob } | { bytes: Uint8Array });

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

// Call straight from a tap when you can: an iPhone only opens its share sheet
// then. Returns false if it refused, so the button can ask for one more tap.
export async function saveToDevice(saving: SavableFile): Promise<boolean> {
  const { name, mime } = saving;
  if (Platform.OS !== "web") {
    const file = new File(Paths.cache, name);
    file.create({ overwrite: true });
    if ("dataBase64" in saving) file.write(saving.dataBase64, { encoding: "base64" });
    else if ("bytes" in saving) file.write(saving.bytes);
    if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(file.uri, { mimeType: mime, dialogTitle: name });
    return true;
  }
  const blob = "blob" in saving ? saving.blob : new Blob([("bytes" in saving ? saving.bytes : fromBase64(saving.dataBase64)) as BlobPart], { type: mime });
  if (isIOS()) {
    const shared = new window.File([blob], name, { type: mime });
    if (typeof navigator.share === "function" && navigator.canShare?.({ files: [shared] })) {
      try {
        await navigator.share({ files: [shared] });
        return true;
      } catch (e) {
        if (e instanceof Error && e.name === "AbortError") return true; // closed on purpose
        if (e instanceof Error && e.name === "NotAllowedError") return false;
      }
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}

export function sizeLabel(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
