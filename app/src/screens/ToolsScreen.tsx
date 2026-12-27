// Handy tools. For now, the file converter: say what you have, pick what you
// want, choose the file.
import React, { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { api, type FileFormat } from "../api";
import { useAuth } from "../AuthContext";
import { Button, ui } from "../components/ui";
import { fonts } from "../theme";
import { pickRawFile, saveToDevice, sizeLabel, type RawFile, type SavableFile } from "../utils/files";

const ALSO_KNOWN_AS: Record<string, string> = { jpeg: "jpg", heif: "heic", tif: "tiff", htm: "html", markdown: "md" };

const extensionOf = (name: string) => {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? "";
  return ALSO_KNOWN_AS[ext] ?? ext;
};

export default function ToolsScreen() {
  const { baseUrl, token } = useAuth();
  const [formats, setFormats] = useState<FileFormat[] | null>(null);
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [file, setFile] = useState<RawFile | null>(null);
  const [result, setResult] = useState<(SavableFile & { size: number }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!token) return;
    setError(null);
    api
      .getFormats(baseUrl, token)
      .then((r) => setFormats(r.formats))
      .catch((e) => setError(e instanceof Error ? e.message : "Couldn't load the converter"));
  }, [baseUrl, token, attempt]);

  const source = formats?.find((f) => f.ext === from);
  const labelFor = (ext: string) => formats?.find((f) => f.ext === ext)?.label ?? ext.toUpperCase();
  const categories = [...new Set(formats?.map((f) => f.category))];

  function changed() {
    setResult(null);
    setError(null);
    setNote("");
  }

  function chooseFrom(ext: string) {
    changed();
    setFrom(ext);
    setTo(null);
    if (file && extensionOf(file.name) !== ext) setFile(null);
  }

  async function chooseFile() {
    changed();
    try {
      const picked = await pickRawFile((name) => (formats?.find((f) => f.ext === extensionOf(name)) ?? source)?.maxMb ?? 10);
      if (!picked) return;
      setFile(picked);
      // If it isn't the type selected above, follow the file.
      const actual = formats?.find((f) => f.ext === extensionOf(picked.name));
      if (actual && actual.ext !== from) {
        setFrom(actual.ext);
        if (to && !actual.to.includes(to)) setTo(null);
        setNote(`That's a ${actual.label} file, so I switched to that.`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't open that file");
    }
  }

  async function convert() {
    if (!token || !file || !to) return;
    changed();
    setBusy(true);
    try {
      setResult(await api.convertFile(baseUrl, token, file.name, file.body, to));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't convert that file");
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!result) return;
    try {
      setNote((await saveToDevice(result)) ? "" : "Tap Save once more.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save that file");
    }
  }

  const chip = (key: string, label: string, on: boolean, onPress: () => void) => (
    <TouchableOpacity key={key} onPress={onPress} disabled={busy} style={[styles.chip, on && styles.chipOn]} accessibilityState={{ selected: on }}>
      <Text style={[styles.chipText, on && styles.chipTextOn]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.title}>File converter</Text>
      <Text style={ui.muted}>
        Nothing you convert here is kept or sent to any AI. You can also attach a file (up to 10 MB) in Chat and just ask.
      </Text>

      {!formats ? (
        error ? (
          <>
            <Text style={ui.error}>{error}</Text>
            <Button label="Try again" onPress={() => setAttempt((n) => n + 1)} />
          </>
        ) : (
          <ActivityIndicator style={styles.gap} />
        )
      ) : (
        <>
          <Text style={styles.step}>1. What do you have?</Text>
          {categories.map((category) => (
            <View key={category}>
              <Text style={styles.category}>{category}</Text>
              <View style={styles.chips}>{formats.filter((f) => f.category === category).map((f) => chip(f.ext, f.label, f.ext === from, () => chooseFrom(f.ext)))}</View>
            </View>
          ))}

          {source ? (
            <>
              <Text style={styles.step}>2. Turn {source.label} into</Text>
              <View style={styles.chips}>
                {source.to.map((ext) =>
                  chip(ext, labelFor(ext), ext === to, () => {
                    changed();
                    setTo(ext);
                  })
                )}
              </View>
            </>
          ) : null}

          {source && to ? (
            <>
              <Text style={styles.step}>3. Choose the file</Text>
              <Text style={ui.muted}>Up to {source.maxMb} MB.</Text>
              <View style={styles.row}>
                <Button label={file ? "Choose a different file" : "Choose file"} quiet onPress={chooseFile} disabled={busy} />
                {file ? (
                  <Text style={styles.fileName} numberOfLines={1}>
                    {file.name} · {sizeLabel(file.size)}
                  </Text>
                ) : null}
              </View>
              {file ? <Button label={busy ? "Converting…" : `Convert to ${labelFor(to)}`} onPress={convert} disabled={busy} /> : null}
            </>
          ) : null}

          {note ? <Text style={ui.muted}>{note}</Text> : null}
          {busy ? (
            <>
              <ActivityIndicator style={styles.gap} />
              <Text style={ui.muted}>Big files can take a few minutes. Keep this page open.</Text>
            </>
          ) : null}
          {error ? <Text style={ui.error}>{error}</Text> : null}

          {result ? (
            <View style={styles.result}>
              <Ionicons name="checkmark-circle" size={22} color="#1e8449" />
              <Text style={styles.fileName} numberOfLines={2}>
                {result.name} · {sizeLabel(result.size)}
              </Text>
              <Button label="Save" onPress={save} />
            </View>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, gap: 10, maxWidth: 640, width: "100%", alignSelf: "center" },
  title: { fontFamily: fonts.bold, fontSize: 22, color: "#000" },
  step: { fontFamily: fonts.semiBold, fontSize: 16, color: "#000", marginTop: 14 },
  category: { fontFamily: fonts.medium, fontSize: 12, color: "#888", marginTop: 4, marginBottom: 6 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { borderWidth: 1, borderColor: "#ddd", borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8 },
  chipOn: { backgroundColor: "#000", borderColor: "#000" },
  chipText: { fontFamily: fonts.medium, fontSize: 14, color: "#222" },
  chipTextOn: { color: "#fff" },
  row: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 10 },
  fileName: { fontFamily: fonts.medium, fontSize: 14, color: "#222", flexShrink: 1 },
  gap: { marginTop: 8 },
  result: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 10, marginTop: 8, padding: 12, borderRadius: 10, backgroundColor: "#eef8f1" },
});
