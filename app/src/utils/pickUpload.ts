import { File } from "expo-file-system";
import { Platform } from "react-native";

export interface Upload {
  name: string;
  isPdf: boolean;
  fileBase64: string;
  // A small preview for lists; empty when one can't be made.
  thumb: string;
}

// A picture is limited by its area, so a long newspaper column keeps a
// readable width and a census sheet keeps its detail.
const MAX_PIXELS = 2600 * 2600;
const MAX_SIDE = 8000;
const THUMB_SIDE = 320;

function shrink(image: HTMLImageElement, side: number, quality: number): string {
  const pixels = image.naturalWidth * image.naturalHeight;
  const scale = Math.min(1, side / Math.max(image.naturalWidth, image.naturalHeight), Math.sqrt(MAX_PIXELS / pixels));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.naturalWidth * scale);
  canvas.height = Math.round(image.naturalHeight * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", quality);
}

function read(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(new Error("Couldn't read that file."));
    reader.readAsDataURL(file);
  });
}

async function prepare(file: globalThis.File): Promise<Upload> {
  const name = file.name.replace(/\.[^.]+$/, "");
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
    return { name, isPdf: true, fileBase64: await read(file), thumb: "" };
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => {
      throw new Error("That doesn't look like a picture this browser can open.");
    });
    // Re-saving as JPEG keeps it small and drops hidden data like the photo's location.
    const full = shrink(image, MAX_SIDE, 0.85);
    return { name, isPdf: false, fileBase64: full.split(",")[1], thumb: shrink(image, THUMB_SIDE, 0.7) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Must be called straight from a tap, like any file chooser in Safari. With
// `several`, the files chosen are the pages of one document, in name order.
export function pickUpload(several = false): Promise<Upload[]> {
  if (Platform.OS !== "web") {
    return File.pickFileAsync().then(async (picked) => {
      if (picked.canceled) return [];
      const fileBase64 = await picked.result.base64();
      const isPdf = picked.result.name.toLowerCase().endsWith(".pdf");
      return [{ name: picked.result.name.replace(/\.[^.]+$/, ""), isPdf, fileBase64, thumb: "" }];
    });
  }
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*,application/pdf";
    input.multiple = several;
    input.style.display = "none";
    input.oncancel = () => {
      input.remove();
      resolve([]);
    };
    input.onchange = () => {
      const files = Array.from(input.files ?? []).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      input.remove();
      (async () => {
        const pages: Upload[] = [];
        // One at a time: large pictures use a lot of memory on a phone.
        for (const file of files) pages.push(await prepare(file));
        return pages;
      })().then(resolve, reject);
    };
    document.body.appendChild(input);
    input.click();
  });
}
