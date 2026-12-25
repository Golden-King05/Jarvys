import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  GestureResponderEvent,
  Image,
  LayoutChangeEvent,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { api, type FamilyFile, type FamilyTree } from "../api";
import { fonts } from "../theme";
import { fullName, lifespan } from "../utils/familyTree";
import { pickUpload } from "../utils/pickUpload";
import ConfirmAction from "./ConfirmAction";
import PanView from "./PanView";
import { Button, Field, ui } from "./ui";

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Props {
  tree: FamilyTree;
  personId: string;
  fileId: number;
  baseUrl: string;
  token: string;
  onClose: () => void;
  onOpenPerson: (id: string) => void;
}

const place = (b: Box) => ({
  left: `${b.x * 100}%` as const,
  top: `${b.y * 100}%` as const,
  width: `${b.w * 100}%` as const,
  height: `${b.h * 100}%` as const,
});

function openPdf(dataUri: string) {
  const bytes = Uint8Array.from(atob(dataUri.split(",")[1]), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const link = document.createElement("a");
  link.href = url;
  link.target = "_blank";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export default function FileViewer({ tree, personId, fileId, baseUrl, token, onClose, onOpenPerson }: Props) {
  const [file, setFile] = useState<FamilyFile | null>(null);
  const [natural, setNatural] = useState({ width: 0, height: 0 });
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(1);
  const [drawing, setDrawing] = useState(false);
  const [draft, setDraft] = useState<Box | null>(null);
  const [marking, setMarking] = useState<Box | null>(null);
  const [who, setWho] = useState(personId);
  const [query, setQuery] = useState("");
  const [note, setNote] = useState("");
  const [selected, setSelected] = useState<number | null>(null);
  const [editing, setEditing] = useState<{ title: string; date: string; description: string; kind: FamilyFile["kind"] } | null>(null);
  const [managing, setManaging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState("");
  const start = useRef({ x: 0, y: 0, pageX: 0, pageY: 0 });

  const attempt = useCallback(async (action: () => Promise<void>) => {
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work.");
    }
  }, []);

  const load = useCallback(
    () => attempt(async () => setFile(await api.getFamilyFile(baseUrl, token, fileId, page))),
    [attempt, baseUrl, token, fileId, page]
  );

  useEffect(() => {
    load();
  }, [load]);

  // Turning the page drops anything half-marked on the last one.
  const turnTo = (n: number) => {
    setPage(n);
    setDrawing(false);
    setDraft(null);
    setMarking(null);
  };
  const turning = Boolean(file) && file!.page !== page;

  const addPages = () =>
    attempt(async () => {
      const pages = await pickUpload(true);
      if (!pages.length) return;
      try {
        for (const [i, p] of pages.entries()) {
          setAdding(`Adding page ${i + 1} of ${pages.length}...`);
          await api.addFamilyPage(baseUrl, token, fileId, { fileBase64: p.fileBase64, thumb: p.thumb });
        }
      } finally {
        setAdding("");
        await load();
      }
    });

  const isImage = file ? file.mime.startsWith("image/") : false;
  const uri = isImage ? file!.dataUri : "";
  useEffect(() => {
    setNatural({ width: 0, height: 0 });
    if (uri) Image.getSize(uri, (width, height) => setNatural({ width, height }));
  }, [uri]);

  // Opens fitted to the width, so a wide census sheet is all there.
  const fit = natural.width && viewport.width ? Math.min(1, viewport.width / natural.width) : 1;
  const scale = Math.min(3, Math.max(fit * 0.5, fit * zoom));
  const width = natural.width * scale;
  const height = natural.height * scale;
  const zoomBy = useCallback((factor: number) => setZoom((z) => Math.min(12, Math.max(0.5, z * factor))), []);

  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  const boxTo = (e: GestureResponderEvent): Box => {
    const x = start.current.x + (e.nativeEvent.pageX - start.current.pageX) / width;
    const y = start.current.y + (e.nativeEvent.pageY - start.current.pageY) / height;
    return {
      x: clamp(Math.min(x, start.current.x)),
      y: clamp(Math.min(y, start.current.y)),
      w: clamp(Math.abs(x - start.current.x)),
      h: clamp(Math.abs(y - start.current.y)),
    };
  };

  const nameOf = (id: string) => (tree.people[id] ? fullName(tree.people[id]) : "Someone no longer in the tree");
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = words.length
    ? Object.values(tree.people)
        .filter((p) => words.every((w) => fullName(p).toLowerCase().includes(w)))
        .slice(0, 6)
    : [];

  const saveMark = () =>
    attempt(async () => {
      setFile(await api.addHighlight(baseUrl, token, fileId, { ...marking!, page: file!.page, personId: who, note: note.trim() }));
      setMarking(null);
      setNote("");
      setQuery("");
    });

  return (
    <View style={styles.cover}>
      <View style={styles.header}>
        <TouchableOpacity onPress={onClose}>
          <Text style={ui.link}>‹ Back</Text>
        </TouchableOpacity>
        <View style={styles.titles}>
          <Text style={styles.title} numberOfLines={1}>
            {file?.title ?? ""}
          </Text>
          {file?.date ? <Text style={ui.muted}>{file.date}</Text> : null}
        </View>
      </View>
      {error ? <Text style={[ui.error, styles.pad]}>{error}</Text> : null}
      {!file ? (
        <ActivityIndicator style={styles.pad} />
      ) : (
        <>
          {file.pages > 1 ? (
            <View style={styles.bar}>
              <Button quiet label="‹" disabled={(turning && !error) || page <= 1} onPress={() => turnTo(page - 1)} />
              <Text style={ui.body}>
                Page {page} of {file.pages}
              </Text>
              <Button quiet label="›" disabled={(turning && !error) || page >= file.pages} onPress={() => turnTo(page + 1)} />
              {turning ? <ActivityIndicator /> : null}
            </View>
          ) : null}
          {isImage ? (
            <>
              <View style={styles.bar}>
                <Button quiet label="−" onPress={() => zoomBy(1 / 1.3)} />
                <Button quiet label="+" onPress={() => zoomBy(1.3)} />
                <Button quiet label="Fit" onPress={() => setZoom(1)} />
                <Button
                  quiet={!drawing}
                  label={drawing ? "Cancel highlight" : "Highlight a name"}
                  onPress={() => {
                    setDrawing(!drawing);
                    setMarking(null);
                    setDraft(null);
                  }}
                />
                {drawing ? <Text style={ui.muted}>Drag a box around the name.</Text> : null}
              </View>
              <View
                style={styles.stage}
                onLayout={(e: LayoutChangeEvent) => {
                  const { width, height } = e.nativeEvent.layout;
                  if (width > 0) setViewport({ width, height });
                }}
              >
                {natural.width ? (
                  <PanView
                    width={width}
                    height={height}
                    focusX={width / 2}
                    focusY={viewport.height / 2}
                    resetKey={`${fileId}-${file.page}`}
                    viewport={viewport}
                    onZoom={zoomBy}
                    locked={drawing}
                  >
                    <View style={{ width, height }}>
                      <Image source={{ uri }} style={{ width, height }} />
                      {file.highlights.filter((h) => h.page === file.page).map((h) => (
                        <TouchableOpacity
                          key={h.id}
                          accessibilityLabel={`Highlight: ${nameOf(h.personId)}`}
                          onPress={() => setSelected(h.id)}
                          style={[styles.mark, place(h), selected === h.id && styles.markOn]}
                        />
                      ))}
                      {marking || draft ? <View pointerEvents="none" style={[styles.mark, styles.markOn, place((draft ?? marking)!)]} /> : null}
                      {drawing ? (
                        <View
                          testID="draw-area"
                          style={[StyleSheet.absoluteFill, Platform.OS === "web" && ({ cursor: "crosshair" } as object)]}
                          onStartShouldSetResponder={() => true}
                          onResponderTerminationRequest={() => false}
                          onResponderGrant={(e) => {
                            const { locationX, locationY, pageX, pageY } = e.nativeEvent;
                            start.current = { x: locationX / width, y: locationY / height, pageX, pageY };
                          }}
                          onResponderMove={(e) => setDraft(boxTo(e))}
                          onResponderRelease={(e) => {
                            const box = boxTo(e);
                            setDraft(null);
                            // A tap rather than a drag marks a name-sized patch there.
                            setMarking(
                              box.w * width > 8 && box.h * height > 8
                                ? box
                                : { x: clamp(start.current.x - 0.08), y: clamp(start.current.y - 0.015), w: 0.16, h: 0.03 }
                            );
                            setWho(personId);
                            setDrawing(false);
                          }}
                        />
                      ) : null}
                    </View>
                  </PanView>
                ) : null}
              </View>
            </>
          ) : (
            <View style={styles.pad}>
              <Button label="Open PDF" onPress={() => openPdf(file.dataUri)} />
              <Text style={ui.muted}>Names can be highlighted on pictures and scans, not inside PDFs.</Text>
            </View>
          )}
          <ScrollView style={[styles.info, managing && styles.infoTall]} contentContainerStyle={styles.infoContent} keyboardShouldPersistTaps="handled">
            {marking ? (
              <View style={styles.form}>
                <Text style={styles.section}>Who is this?</Text>
                <Text style={ui.body}>{nameOf(who)}</Text>
                <Field value={query} onChangeText={setQuery} placeholder="Someone else? Type a name" />
                {matches.map((m) => (
                  <TouchableOpacity
                    key={m.id}
                    onPress={() => {
                      setWho(m.id);
                      setQuery("");
                    }}
                  >
                    <Text style={ui.link}>
                      {fullName(m)} <Text style={ui.muted}>{lifespan(m)}</Text>
                    </Text>
                  </TouchableOpacity>
                ))}
                <Field value={note} onChangeText={setNote} placeholder="What does this tell us?" multiline />
                <View style={styles.bar}>
                  <Button label="Save highlight" onPress={saveMark} />
                  <Button quiet label="Cancel" onPress={() => setMarking(null)} />
                </View>
              </View>
            ) : null}
            {file.highlights.length ? <Text style={styles.section}>Named on this</Text> : null}
            {file.highlights.map((h) => (
              <TouchableOpacity
                key={h.id}
                onPress={() => {
                  if (h.page !== page) turnTo(h.page);
                  setSelected(h.id);
                }}
                style={[styles.row, selected === h.id && styles.rowOn]}
              >
                <TouchableOpacity onPress={() => onOpenPerson(h.personId)}>
                  <Text style={ui.link}>{nameOf(h.personId)}</Text>
                </TouchableOpacity>
                {h.note ? <Text style={ui.body}>{h.note}</Text> : null}
                <Text style={ui.muted}>
                  {file.pages > 1 ? `Page ${h.page} · ` : ""}Marked by {h.author === "You" ? "you" : h.author}
                </Text>
                {selected === h.id ? (
                  <ConfirmAction
                    label="Remove highlight"
                    warning="Remove this highlight and its note?"
                    action="Remove highlight"
                    onConfirm={() =>
                      attempt(async () => {
                        await api.deleteHighlight(baseUrl, token, h.id);
                        setSelected(null);
                        await load();
                      })
                    }
                  />
                ) : null}
              </TouchableOpacity>
            ))}
            {editing ? (
              <View style={styles.form}>
                <Field value={editing.title} onChangeText={(title) => setEditing({ ...editing, title })} placeholder="Title" />
                <Field value={editing.date} onChangeText={(date) => setEditing({ ...editing, date })} placeholder="Date, like 5 Mar 1930" />
                <Field
                  value={editing.description}
                  onChangeText={(description) => setEditing({ ...editing, description })}
                  placeholder="About this"
                  multiline
                />
                <View style={styles.bar}>
                  <Button
                    quiet={editing.kind !== "document"}
                    label="Document"
                    onPress={() => setEditing({ ...editing, kind: "document" })}
                  />
                  <Button quiet={editing.kind !== "image"} label="Image" onPress={() => setEditing({ ...editing, kind: "image" })} />
                </View>
                <View style={styles.bar}>
                  <Button
                    label="Save"
                    disabled={!editing.title.trim()}
                    onPress={() =>
                      attempt(async () => {
                        await api.updateFamilyFile(baseUrl, token, fileId, editing);
                        await load();
                        setEditing(null);
                      })
                    }
                  />
                  <Button quiet label="Cancel" onPress={() => setEditing(null)} />
                </View>
              </View>
            ) : (
              <>
                {file.description ? <Text style={ui.body}>{file.description}</Text> : null}
                <View style={styles.bar}>
                  <TouchableOpacity
                    onPress={() =>
                      setEditing({ title: file.title, date: file.date, description: file.description, kind: file.kind })
                    }
                  >
                    <Text style={ui.link}>Edit details</Text>
                  </TouchableOpacity>
                  {file.kind === "document" ? (
                    <TouchableOpacity disabled={Boolean(adding)} onPress={addPages}>
                      <Text style={ui.link}>{adding || "Add pages"}</Text>
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity onPress={() => setManaging(!managing)}>
                    <Text style={ui.muted}>{managing ? "Hide options" : "More options"}</Text>
                  </TouchableOpacity>
                </View>
                {managing ? (
                  <View style={styles.manage}>
                    {file.pages > 1 ? (
                      <ConfirmAction
                        key={`page-${page}`}
                        label={`Remove page ${page}`}
                        warning={`Remove page ${page} of “${file.title}” and its highlights? This can't be undone.`}
                        action="Remove page"
                        disabled={turning}
                        onConfirm={() =>
                          attempt(async () => {
                            const next = await api.deleteFamilyPage(baseUrl, token, fileId, file.page);
                            setFile(next);
                            setPage(next.page);
                          })
                        }
                      />
                    ) : null}
                    <ConfirmAction
                      label={file.kind === "document" ? "Delete this document" : "Delete this picture"}
                      warning={`Delete “${file.title}” from everyone it's attached to? This can't be undone.`}
                      action="Delete for good"
                      onConfirm={() =>
                        attempt(async () => {
                          await api.deleteFamilyFile(baseUrl, token, fileId);
                          onClose();
                        })
                      }
                    />
                  </View>
                ) : null}
              </>
            )}
          </ScrollView>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  cover: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "#fff" },
  header: { flexDirection: "row", alignItems: "center", gap: 14, padding: 12, borderBottomWidth: 1, borderBottomColor: "#eee" },
  titles: { flex: 1 },
  title: { fontFamily: fonts.semiBold, fontSize: 16 },
  pad: { padding: 14, gap: 8 },
  bar: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 4 },
  stage: { flex: 1, overflow: "hidden", backgroundColor: "#f4f4f4" },
  mark: { position: "absolute", backgroundColor: "rgba(255, 214, 0, 0.28)", borderWidth: 1, borderColor: "rgba(180, 140, 0, 0.8)" },
  markOn: { borderWidth: 3, borderColor: "#d35400" },
  info: { flexGrow: 0, maxHeight: "34%", borderTopWidth: 1, borderTopColor: "#eee" },
  infoTall: { maxHeight: "60%" },
  infoContent: { padding: 14, gap: 8 },
  form: { gap: 8 },
  manage: { gap: 6, paddingHorizontal: 12, paddingTop: 6, borderTopWidth: 1, borderTopColor: "#f0f0f0" },
  section: { fontFamily: fonts.semiBold, fontSize: 12, color: "#999", textTransform: "uppercase" },
  row: { gap: 2, padding: 8, borderRadius: 8, borderWidth: 1, borderColor: "#eee" },
  rowOn: { borderColor: "#d35400" },
});
