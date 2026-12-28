// Joining and splitting PDFs. It all happens on this device: nothing is sent
// anywhere, so there's no waiting on the server.
import React, { useState } from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { bytesOf, pickRawFiles, saveToDevice, sizeLabel, type RawFile } from "../../utils/files";
import { parsePages } from "../../utils/pages";
import { kit } from "../kit";
import { Button, Field, ui } from "../ui";

const stem = (name: string) => name.replace(/\.[a-z0-9]+$/i, "") || "file";

// A result waits for its own tap: an iPhone only opens the share sheet then.
function Result({ file }: { file: { name: string; bytes: Uint8Array } }) {
  const [note, setNote] = useState("");
  return (
    <View style={kit.buttons}>
      <Button label={`Save ${file.name}`} onPress={async () => setNote((await saveToDevice({ name: file.name, mime: "application/pdf", bytes: file.bytes })) ? "" : "Tap Save once more.")} />
      <Text style={ui.muted}>{note || sizeLabel(file.bytes.length)}</Text>
    </View>
  );
}

const friendly = (e: unknown, name: string) => {
  const message = e instanceof Error ? e.message : "";
  if (/encrypt/i.test(message)) return `${name} is password-protected, so it can’t be changed.`;
  if (/pages|over/i.test(message)) return message;
  return `${name} couldn’t be read. It may be damaged.`;
};

export function CombineTool() {
  const [files, setFiles] = useState<RawFile[]>([]);
  const [result, setResult] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const change = (next: RawFile[]) => {
    setFiles(next);
    setResult(null);
    setError("");
  };

  async function add() {
    try {
      const picked = await pickRawFiles(true);
      const usable = picked.filter((f) => /\.(pdf|jpe?g|png)$/i.test(f.name));
      change([...files, ...usable]);
      if (usable.length < picked.length) setError("Only PDF, JPG and PNG files can be joined. Use the converter for other types first.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t open that");
    }
  }

  function move(index: number, by: number) {
    const next = [...files];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    change(next);
  }

  async function join() {
    setBusy(true);
    setError("");
    let current = "";
    try {
      const { PDFDocument } = await import("pdf-lib");
      const out = await PDFDocument.create();
      for (const file of files) {
        current = file.name;
        const bytes = await bytesOf(file);
        if (/\.pdf$/i.test(file.name)) {
          const source = await PDFDocument.load(bytes);
          (await out.copyPages(source, source.getPageIndices())).forEach((page) => out.addPage(page));
        } else {
          const picture = bytes[0] === 0x89 ? await out.embedPng(bytes) : await out.embedJpg(bytes);
          // Fitted onto a letter page, turned to suit the picture.
          const wide = picture.width > picture.height;
          const page = out.addPage(wide ? [792, 612] : [612, 792]);
          const scale = Math.min((page.getWidth() - 36) / picture.width, (page.getHeight() - 36) / picture.height);
          const [w, h] = [picture.width * scale, picture.height * scale];
          page.drawImage(picture, { x: (page.getWidth() - w) / 2, y: (page.getHeight() - h) / 2, width: w, height: h });
        }
      }
      setResult({ name: files.length === 1 ? `${stem(files[0].name)}.pdf` : "combined.pdf", bytes: await out.save() });
    } catch (e) {
      setError(friendly(e, current));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: 8 }}>
      <Text style={ui.muted}>Pick PDFs and pictures, put them in order, and get one PDF. Nothing leaves your device.</Text>
      <View style={kit.buttons}>
        <Button quiet label={files.length ? "Add more files" : "Choose files"} onPress={add} />
        {files.length ? (
          <TouchableOpacity onPress={() => change([])}>
            <Text style={ui.link}>Start over</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      {files.map((f, i) => (
        <View key={`${f.name}-${i}`} style={[kit.row, kit.line]}>
          <Text style={[kit.text, kit.grow]} numberOfLines={1}>
            {i + 1}. {f.name}
          </Text>
          <Text style={ui.muted}>{sizeLabel(f.size)}</Text>
          <TouchableOpacity onPress={() => move(i, -1)} disabled={i === 0} hitSlop={8} accessibilityLabel={`Move ${f.name} up`}>
            <Ionicons name="arrow-up" size={18} color={i === 0 ? "#ddd" : "#333"} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => move(i, 1)} disabled={i === files.length - 1} hitSlop={8} accessibilityLabel={`Move ${f.name} down`}>
            <Ionicons name="arrow-down" size={18} color={i === files.length - 1 ? "#ddd" : "#333"} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => change(files.filter((_, n) => n !== i))} hitSlop={8} accessibilityLabel={`Remove ${f.name}`}>
            <Ionicons name="close" size={18} color="#999" />
          </TouchableOpacity>
        </View>
      ))}
      {files.length ? <Button label={busy ? "Working…" : "Make one PDF"} onPress={join} disabled={busy} /> : null}
      {error ? <Text style={ui.error}>{error}</Text> : null}
      {result ? <Result file={result} /> : null}
    </View>
  );
}

export function SplitTool() {
  const [file, setFile] = useState<{ raw: RawFile; bytes: Uint8Array; pages: number } | null>(null);
  const [wanted, setWanted] = useState("");
  const [turn, setTurn] = useState(false);
  const [result, setResult] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function choose() {
    setError("");
    setResult(null);
    let name = "That file";
    try {
      const [raw] = await pickRawFiles(false);
      if (!raw) return;
      name = raw.name;
      const bytes = await bytesOf(raw);
      const { PDFDocument } = await import("pdf-lib");
      const pages = (await PDFDocument.load(bytes)).getPageCount();
      setFile({ raw, bytes, pages });
      setWanted(pages > 1 ? `1-${pages}` : "1");
    } catch (e) {
      setFile(null);
      setError(friendly(e, name));
    }
  }

  async function make() {
    if (!file) return;
    const pages = parsePages(wanted, file.pages);
    if (!pages) return setError(`Write page numbers between 1 and ${file.pages}, like 1-3, 5.`);
    setBusy(true);
    setError("");
    try {
      const { PDFDocument, degrees } = await import("pdf-lib");
      const source = await PDFDocument.load(file.bytes);
      const out = await PDFDocument.create();
      for (const page of await out.copyPages(source, pages.map((p) => p - 1))) {
        if (turn) page.setRotation(degrees((page.getRotation().angle + 90) % 360));
        out.addPage(page);
      }
      setResult({ name: `${stem(file.raw.name)}-pages.pdf`, bytes: await out.save() });
    } catch (e) {
      setError(friendly(e, file.raw.name));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: 8 }}>
      <Text style={ui.muted}>Keep only the pages you want, in the order you write them, and turn them if they’re sideways. Nothing leaves your device.</Text>
      <View style={kit.buttons}>
        <Button quiet label={file ? "Choose a different PDF" : "Choose a PDF"} onPress={choose} />
      </View>
      {file ? (
        <>
          <Text style={kit.text}>
            {file.raw.name} · {file.pages} page{file.pages === 1 ? "" : "s"}
          </Text>
          <Field
            value={wanted}
            onChangeText={(t) => {
              setWanted(t);
              setResult(null);
            }}
            placeholder="Pages to keep, like 1-3, 5"
            accessibilityLabel="Pages to keep"
          />
          <TouchableOpacity
            style={kit.row}
            onPress={() => {
              setTurn(!turn);
              setResult(null);
            }}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: turn }}
          >
            <Ionicons name={turn ? "checkbox" : "square-outline"} size={22} color="#000" />
            <Text style={kit.text}>Turn the pages a quarter turn to the right</Text>
          </TouchableOpacity>
          <Button label={busy ? "Working…" : "Make the new PDF"} onPress={make} disabled={busy} />
        </>
      ) : null}
      {error ? <Text style={ui.error}>{error}</Text> : null}
      {result ? <Result file={result} /> : null}
    </View>
  );
}
