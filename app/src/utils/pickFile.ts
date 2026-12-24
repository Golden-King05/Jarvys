import { File } from "expo-file-system";
import { Platform } from "react-native";

// Opens the system file chooser and resolves with the file as base64, or null
// if it was cancelled. Must be called straight from a tap: Safari refuses to
// open the chooser after anything asynchronous.
export function pickFileAsBase64(): Promise<string | null> {
  if (Platform.OS !== "web") {
    return File.pickFileAsync().then((picked) => (picked.canceled ? null : picked.result.base64()));
  }

  return new Promise((resolve, reject) => {
    // No `accept` filter: iOS Safari greys out extensions it doesn't know, .ged among them.
    const input = document.createElement("input");
    input.type = "file";
    input.style.display = "none";
    const finish = () => input.remove();
    input.oncancel = () => {
      finish();
      resolve(null);
    };
    input.onchange = () => {
      const file = input.files?.[0];
      finish();
      if (!file) return resolve(null);
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
      reader.onerror = () => reject(new Error("Couldn't read that file."));
      reader.readAsDataURL(file);
    };
    document.body.appendChild(input);
    input.click();
  });
}
