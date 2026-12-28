// Making a picture smaller, on this device.
import React, { useState } from "react";
import { Image, Platform, Text, View } from "react-native";
import { pickRawFiles, saveToDevice, sizeLabel, type RawFile, type SavableFile } from "../../utils/files";
import { Chips, kit } from "../kit";
import { Button, ui } from "../ui";

const SIZES = ["800", "1600", "2400", "full"] as const;
const LABELS = { "800": "Small", "1600": "Medium", "2400": "Large", full: "Same size" };

type Made = SavableFile & { size: number; width: number; height: number; preview: string };

async function shrink(file: RawFile, longest: number): Promise<Made> {
  const name = `${file.name.replace(/\.[a-z0-9]+$/i, "")}-small.jpg`;
  if (Platform.OS !== "web") throw new Error("Shrinking pictures works in the web version of Jarvys.");
  // "from-image" keeps a phone photo the right way up.
  const bitmap = await createImageBitmap(file.body as Blob, { imageOrientation: "from-image" });
  const scale = Math.min(1, longest / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d")!;
  // JPG has no see-through, so lay it on white.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
  if (!blob) throw new Error("This device couldn’t make that picture. Try a smaller size.");
  return { name, mime: "image/jpeg", blob, size: blob.size, width: canvas.width, height: canvas.height, preview: URL.createObjectURL(blob) };
}

export default function PictureTool() {
  const [file, setFile] = useState<RawFile | null>(null);
  const [size, setSize] = useState<(typeof SIZES)[number]>("1600");
  const [made, setMade] = useState<Made | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  async function run(picked: RawFile, wanted: (typeof SIZES)[number]) {
    setBusy(true);
    setError("");
    setNote("");
    try {
      const next = await shrink(picked, wanted === "full" ? 12000 : Number(wanted));
      setMade((old) => {
        if (old) URL.revokeObjectURL(old.preview);
        return next;
      });
    } catch (e) {
      setMade(null);
      const message = e instanceof Error ? e.message : "";
      setError(/decode|source image/i.test(message) ? "This browser can’t open that picture. Convert it to JPG first." : message || "Couldn’t shrink that picture");
    } finally {
      setBusy(false);
    }
  }

  async function choose() {
    setError("");
    try {
      const [picked] = await pickRawFiles(false);
      if (!picked) return;
      setFile(picked);
      await run(picked, size);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t open that");
    }
  }

  return (
    <View style={{ gap: 8 }}>
      <Text style={ui.muted}>Make a photo small enough to send or upload. Nothing leaves your device.</Text>
      <Chips
        options={SIZES}
        value={size}
        labels={LABELS}
        onPick={(next) => {
          setSize(next);
          if (file) void run(file, next);
        }}
      />
      <View style={kit.buttons}>
        <Button quiet label={file ? "Choose a different picture" : "Choose a picture"} onPress={choose} />
      </View>
      {file ? (
        <Text style={ui.muted}>
          Was {sizeLabel(file.size)}
          {made ? ` · now ${sizeLabel(made.size)} (${made.width} × ${made.height})` : ""}
        </Text>
      ) : null}
      {busy ? <Text style={ui.muted}>Working…</Text> : null}
      {error ? <Text style={ui.error}>{error}</Text> : null}
      {made ? (
        <>
          <Image source={{ uri: made.preview }} style={{ width: "100%", height: 220 }} resizeMode="contain" accessibilityLabel="Preview" />
          <View style={kit.buttons}>
            <Button label="Save" onPress={async () => setNote((await saveToDevice(made)) ? "" : "Tap Save once more.")} />
            {note ? <Text style={ui.muted}>{note}</Text> : null}
          </View>
        </>
      ) : null}
    </View>
  );
}
