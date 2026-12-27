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

const tooBig = (name: string) => new Error(`${name} is over 10 MB, which is the most I can take.`);

function read(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(new Error("Couldn't read that file."));
    reader.readAsDataURL(file);
  });
}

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
  return new Promise((resolve, reject) => {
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
      (async () => {
        const out: PickedFile[] = [];
        for (const f of files) {
          if (f.size > MAX_FILE_BYTES) throw tooBig(f.name);
          out.push({ name: f.name, size: f.size, base64: await read(f) });
        }
        return out;
      })().then(resolve, reject);
    };
    document.body.appendChild(input);
    input.click();
  });
}

export interface SavableFile {
  name: string;
  mime: string;
  dataBase64: string;
}

// Call straight from a tap when you can: an iPhone only opens its share sheet
// then. Returns false if it refused, so the button can ask for one more tap.
export async function saveToDevice({ name, mime, dataBase64 }: SavableFile): Promise<boolean> {
  if (Platform.OS !== "web") {
    const file = new File(Paths.cache, name);
    file.create({ overwrite: true });
    file.write(dataBase64, { encoding: "base64" });
    if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(file.uri, { mimeType: mime, dialogTitle: name });
    return true;
  }
  const binary = atob(dataBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const blob = new Blob([bytes], { type: mime });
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
