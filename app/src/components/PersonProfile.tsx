import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { api, type Confidence, type FamilyProfile, type FamilyTree, type ProfileFile } from "../api";
import { fonts } from "../theme";
import { factText, fullName, lifespan, siblingIds, yearOf } from "../utils/familyTree";
import { findPlace, type Point } from "../utils/findPlace";
import { pickUpload, type Upload } from "../utils/pickUpload";
import NameWithConfidence from "./Confidence";
import ConfirmAction from "./ConfirmAction";
import FileViewer from "./FileViewer";
import MarkToggles from "./MarkToggles";
import PlaceMap from "./PlaceMap";
import { Button, Field, ui } from "./ui";

interface Props {
  tree: FamilyTree;
  personId: string;
  baseUrl: string;
  token: string;
  onClose: () => void;
  onOpenPerson: (id: string) => void;
}

const emptyEvent = { date: "", title: "", place: "", details: "" };

// A block of text that turns into a box to type in.
function Writing({ value, empty, action, onSave }: { value: string; empty: string; action: string; onSave: (v: string) => Promise<boolean> }) {
  const [draft, setDraft] = useState<string | null>(null);
  if (draft !== null) {
    return (
      <View style={styles.form}>
        <Field value={draft} onChangeText={setDraft} multiline style={styles.writing} autoFocus />
        <View style={styles.buttons}>
          <Button label="Save" onPress={async () => (await onSave(draft.trim())) && setDraft(null)} />
          <Button quiet label="Cancel" onPress={() => setDraft(null)} />
        </View>
      </View>
    );
  }
  return (
    <View style={styles.form}>
      <Text style={value ? ui.body : ui.muted}>{value || empty}</Text>
      <TouchableOpacity onPress={() => setDraft(value)}>
        <Text style={ui.link}>{value ? "Edit" : action}</Text>
      </TouchableOpacity>
    </View>
  );
}

// Changing how sure we are, and why.
function Rating({ value, onSave }: { value: Confidence | null | undefined; onSave: (percent: number | null, reason: string) => Promise<boolean> }) {
  const [draft, setDraft] = useState<{ percent: string; reason: string } | null>(null);
  if (!draft) {
    return (
      <TouchableOpacity onPress={() => setDraft({ percent: value ? String(value.percent) : "", reason: value?.reason ?? "" })}>
        <Text style={ui.link}>{value ? "Change rating" : "Rate how sure you are"}</Text>
      </TouchableOpacity>
    );
  }
  const percent = Number(draft.percent);
  const valid = /^\d{1,3}$/.test(draft.percent.trim()) && percent <= 100;
  const save = async (p: number | null) => (await onSave(p, p === null ? "" : draft.reason.trim())) && setDraft(null);
  return (
    <View style={[styles.form, styles.rating]}>
      <Field
        value={draft.percent}
        onChangeText={(t) => setDraft({ ...draft, percent: t })}
        placeholder="How sure, 0 to 100"
        keyboardType="number-pad"
        maxLength={3}
      />
      <Field value={draft.reason} onChangeText={(reason) => setDraft({ ...draft, reason })} placeholder="Why?" multiline />
      <View style={styles.buttons}>
        <Button label="Save" disabled={!valid} onPress={() => save(percent)} />
        <Button quiet label="Cancel" onPress={() => setDraft(null)} />
        {value ? <Button quiet label="Clear rating" onPress={() => save(null)} /> : null}
      </View>
    </View>
  );
}

export default function PersonProfile({ tree, personId, baseUrl, token, onClose, onOpenPerson }: Props) {
  const [profile, setProfile] = useState<FamilyProfile | null>(null);
  const [places, setPlaces] = useState<Record<string, Point>>({});
  const [focus, setFocus] = useState<number | undefined>();
  const [event, setEvent] = useState<typeof emptyEvent | null>(null);
  const [upload, setUpload] = useState<{ pages: Upload[]; kind: ProfileFile["kind"]; title: string; date: string; description: string } | null>(null);
  const [sending, setSending] = useState("");
  const [fileId, setFileId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scroller = useRef<ScrollView>(null);
  const person = tree.people[personId];

  // Resolves to whether it worked, so a form only closes once its text is saved.
  const run = useCallback(async (action: () => Promise<FamilyProfile>) => {
    setError(null);
    setBusy(true);
    try {
      setProfile(await action());
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work.");
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  const reload = useCallback(() => run(() => api.getPersonProfile(baseUrl, token, personId)), [run, baseUrl, token, personId]);

  useEffect(() => {
    setProfile(null);
    setFocus(undefined);
    setEvent(null);
    setUpload(null);
    setFileId(null);
    scroller.current?.scrollTo({ y: 0, animated: false });
    reload();
  }, [reload]);

  // Places are looked up one at a time; pins appear as they're found.
  const wanted = (profile?.timeline ?? []).map((e) => e.place).filter(Boolean).join("\n");
  useEffect(() => {
    let gone = false;
    (async () => {
      for (const place of new Set(wanted.split("\n").filter(Boolean))) {
        if (gone) return;
        if (place in places) continue;
        try {
          const point = await findPlace(place);
          if (!gone) setPlaces((p) => ({ ...p, [place]: point }));
        } catch {
          // The timeline reads fine without a pin.
        }
      }
    })();
    return () => {
      gone = true;
    };
  }, [wanted]);

  if (!person) return null;

  const born = Number(yearOf(person.birth));
  const age = (date: string) => {
    const year = Number(yearOf({ date }));
    return born && year > born && year - born < 120 ? `age ${year - born}` : "";
  };

  // Stops are numbered in the order they happened.
  let n = 0;
  const entries = (profile?.timeline ?? []).map((e) => ({ ...e, n: places[e.place] ? ++n : undefined }));
  const points = entries.flatMap((e) => (e.n ? [{ n: e.n, ...places[e.place]!, label: `${e.title} · ${e.place}` }] : []));

  const files = profile?.files ?? [];
  const portrait = files.find((f) => f.kind === "image" && f.thumb)?.thumb;
  const family = [
    { label: "Parents", ids: [person.father, person.mother].filter((id): id is string => Boolean(id)) },
    { label: "Married", ids: person.spouses.map((s) => s.id) },
    { label: "Siblings", ids: siblingIds(tree, person.id) },
    { label: "Children", ids: person.children },
  ].filter((g) => g.ids.length);

  // Documents can be several pages; a photo is just the one picture.
  async function choose(kind: ProfileFile["kind"], adding = false) {
    setError(null);
    try {
      const pages = await pickUpload(kind === "document");
      if (!pages.length) return;
      setUpload((u) =>
        adding && u ? { ...u, pages: [...u.pages, ...pages] } : { pages, kind, title: pages[0].name, date: "", description: "" }
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't read that file.");
    }
  }

  const send = async () => {
    if (!upload) return;
    const { pages, kind, title, date, description } = upload;
    const [first, ...rest] = pages;
    const sent = { personId, kind, title: title.trim(), date: date.trim(), description, fileBase64: first.fileBase64, thumb: first.thumb };
    await run(async () => {
      setSending(pages.length > 1 ? `Adding page 1 of ${pages.length}...` : "Adding...");
      const added = await api.addFamilyFile(baseUrl, token, sent);
      // The document exists from here, so a later failure mustn't add it twice.
      setUpload(null);
      try {
        for (const [i, page] of rest.entries()) {
          setSending(`Adding page ${i + 2} of ${pages.length}...`);
          await api.addFamilyPage(baseUrl, token, added.addedFileId, { fileBase64: page.fileBase64, thumb: page.thumb });
        }
      } catch (e) {
        setError(`Not every page was added. Open the document to add the rest. (${e instanceof Error ? e.message : "No connection."})`);
      }
      return api.getPersonProfile(baseUrl, token, personId);
    });
    setSending("");
  };

  const uploadForm = (kind: ProfileFile["kind"]) =>
    upload?.kind === kind ? (
      <View style={styles.form}>
        <View style={styles.grid}>
          {upload.pages.map((page, i) => (
            <View key={i} style={styles.page1}>
              {page.thumb ? (
                <Image source={{ uri: page.thumb }} style={styles.preview} resizeMode="contain" />
              ) : (
                <View style={[styles.preview, styles.noThumb]}>
                  <Text style={ui.muted}>{page.isPdf ? "PDF" : "File"}</Text>
                </View>
              )}
              {upload.pages.length > 1 ? (
                <TouchableOpacity onPress={() => setUpload({ ...upload, pages: upload.pages.filter((_, n) => n !== i) })}>
                  <Text style={ui.muted}>
                    Page {i + 1} · <Text style={ui.danger}>Remove</Text>
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ))}
        </View>
        {kind === "document" ? (
          <TouchableOpacity disabled={busy} onPress={() => choose(kind, true)}>
            <Text style={ui.link}>Add another page</Text>
          </TouchableOpacity>
        ) : null}
        <Field value={upload.title} onChangeText={(title) => setUpload({ ...upload, title })} placeholder="Title" />
        <Field value={upload.date} onChangeText={(date) => setUpload({ ...upload, date })} placeholder="Date, like 1930 (optional)" />
        <Field
          value={upload.description}
          onChangeText={(description) => setUpload({ ...upload, description })}
          placeholder="About this (optional)"
          multiline
        />
        <View style={styles.buttons}>
          <Button label={busy ? sending || "Adding..." : "Add"} disabled={busy || !upload.title.trim()} onPress={send} />
          <Button quiet label="Cancel" onPress={() => setUpload(null)} />
        </View>
      </View>
    ) : sending && kind === "document" ? (
      <Text style={ui.muted}>{sending}</Text>
    ) : null;

  const thumb = (f: ProfileFile, style: object) =>
    f.thumb ? (
      <Image source={{ uri: f.thumb }} style={style} resizeMode={f.kind === "document" ? "contain" : "cover"} />
    ) : (
      <View style={[style, styles.noThumb]}>
        <Text style={ui.muted}>{f.mime === "application/pdf" ? "PDF" : "File"}</Text>
      </View>
    );

  const documents = files.filter((f) => f.kind === "document");
  const images = files.filter((f) => f.kind === "image");

  return (
    <View style={styles.cover}>
      <View style={styles.header}>
        <TouchableOpacity onPress={onClose}>
          <Text style={ui.link}>‹ Family tree</Text>
        </TouchableOpacity>
      </View>
      <ScrollView ref={scroller} contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <View style={styles.column}>
          <View style={styles.hero}>
            {portrait ? (
              <Image source={{ uri: portrait }} style={styles.portrait} />
            ) : (
              <View style={[styles.portrait, styles.initials]}>
                <Text style={styles.initialsText}>{`${person.given[0] ?? ""}${person.surname[0] ?? ""}`}</Text>
              </View>
            )}
            <NameWithConfidence
              key={personId}
              name={fullName(person)}
              nameStyle={styles.name}
              confidence={profile?.confidence}
              hide={personId === tree.rootId}
              center
            >
              {lifespan(person) ? <Text style={styles.years}>{lifespan(person)}</Text> : null}
            </NameWithConfidence>
            {person.birth ? <Text style={ui.muted}>Born {factText(person.birth)}</Text> : null}
            {person.death && factText(person.death) ? <Text style={ui.muted}>Died {factText(person.death)}</Text> : null}
            {profile ? (
              <MarkToggles
                marks={profile.marks ?? []}
                onToggle={(mark, on) => run(() => api.setPersonMark(baseUrl, token, personId, mark, on))}
              />
            ) : null}
            {profile && personId !== tree.rootId ? (
              <Rating
                key={personId}
                value={profile.confidence}
                onSave={(percent, reason) => run(() => api.setConfidence(baseUrl, token, personId, percent, reason))}
              />
            ) : null}
          </View>

          {family.map((group) => (
            <View key={group.label} style={styles.family}>
              <Text style={ui.muted}>{group.label}</Text>
              {group.ids.map((id) =>
                tree.people[id] ? (
                  <TouchableOpacity key={id} onPress={() => onOpenPerson(id)} style={styles.chip}>
                    <Text style={ui.link}>{fullName(tree.people[id])}</Text>
                  </TouchableOpacity>
                ) : null
              )}
            </View>
          ))}

          {error ? <Text style={ui.error}>{error}</Text> : null}
          {!profile ? (
            error ? <Button quiet label="Try again" onPress={reload} /> : <ActivityIndicator />
          ) : (
            <>
              <Text style={styles.heading}>In short</Text>
              <Writing
                key={`summary-${personId}`}
                value={profile.summary}
                empty="A few lines about who they were. These show beside the family tree."
                action="Write a short note"
                onSave={(summary) => run(() => api.saveProfileText(baseUrl, token, personId, { summary }))}
              />

              <Text style={styles.heading}>Life story</Text>
              <Writing
                key={`story-${personId}`}
                value={profile.story}
                empty="Nothing written yet."
                action="Write their story"
                onSave={(story) => run(() => api.saveProfileText(baseUrl, token, personId, { story }))}
              />
              {profile.canRestore ? (
                <TouchableOpacity onPress={() => run(() => api.restoreProfileText(baseUrl, token, personId))}>
                  <Text style={ui.link}>{profile.updatedBy} changed this text. Put mine back</Text>
                </TouchableOpacity>
              ) : null}

              <Text style={styles.heading}>Timeline</Text>
              {points.length ? <PlaceMap key={personId} points={points} focus={focus} /> : null}
              {entries.length === 0 ? <Text style={ui.muted}>No dated events yet.</Text> : null}
              <View>
                {entries.map((e, i) => (
                  <View key={e.eventId ? `e${e.eventId}` : e.fileId ? `f${e.fileId}` : `t${i}`} style={styles.entry}>
                    <View style={styles.when}>
                      <Text style={styles.date}>{e.date ? factText({ date: e.date }) : "Undated"}</Text>
                      <Text style={ui.muted}>{age(e.date)}</Text>
                    </View>
                    <View style={styles.what}>
                      <Text style={styles.entryTitle}>{e.title}</Text>
                      {e.place ? (
                        <TouchableOpacity
                          disabled={!e.n}
                          onPress={() => {
                            setFocus(undefined);
                            setTimeout(() => setFocus(e.n));
                          }}
                        >
                          <Text style={e.n ? ui.link : ui.muted}>
                            {e.n ? `${e.n} · ` : ""}
                            {e.place}
                          </Text>
                        </TouchableOpacity>
                      ) : null}
                      {e.details ? <Text style={ui.body}>{e.details}</Text> : null}
                      {e.fileId ? (
                        <TouchableOpacity onPress={() => setFileId(e.fileId!)}>
                          {e.thumb ? <Image source={{ uri: e.thumb }} style={styles.inline} resizeMode="contain" /> : null}
                          <Text style={ui.link}>View</Text>
                        </TouchableOpacity>
                      ) : null}
                      {e.eventId ? (
                        <View style={styles.buttons}>
                          {e.author !== "You" ? <Text style={ui.muted}>Added by {e.author}</Text> : null}
                          <ConfirmAction
                            label="Remove"
                            warning={`Remove “${e.title}” from the timeline? It can't be brought back.`}
                            action="Remove entry"
                            onConfirm={() =>
                              run(async () => {
                                await api.deleteLifeEvent(baseUrl, token, e.eventId!);
                                return api.getPersonProfile(baseUrl, token, personId);
                              })
                            }
                          />
                        </View>
                      ) : null}
                    </View>
                  </View>
                ))}
              </View>
              {event ? (
                <View style={styles.form}>
                  <Field value={event.title} onChangeText={(title) => setEvent({ ...event, title })} placeholder="What happened" />
                  <Field value={event.date} onChangeText={(date) => setEvent({ ...event, date })} placeholder="Date, like 5 Mar 1930 or 1930" />
                  <Field value={event.place} onChangeText={(place) => setEvent({ ...event, place })} placeholder="Place, like Columbus, Ohio" />
                  <Field value={event.details} onChangeText={(details) => setEvent({ ...event, details })} placeholder="Details" multiline />
                  <View style={styles.buttons}>
                    <Button
                      label="Add to timeline"
                      disabled={busy || !event.title.trim()}
                      onPress={async () => {
                        const sent = { ...event, title: event.title.trim() };
                        if (await run(() => api.addLifeEvent(baseUrl, token, personId, sent))) setEvent(null);
                      }}
                    />
                    <Button quiet label="Cancel" onPress={() => setEvent(null)} />
                  </View>
                </View>
              ) : (
                <Button quiet label="Add an event" onPress={() => setEvent(emptyEvent)} />
              )}

              <Text style={styles.heading}>Documents</Text>
              <Text style={ui.muted}>Newspaper articles, immigration forms, census pages.</Text>
              {documents.map((f) => (
                <TouchableOpacity key={f.id} style={styles.card} onPress={() => setFileId(f.id)}>
                  {thumb(f, styles.cardThumb)}
                  <View style={styles.what}>
                    <Text style={styles.entryTitle}>{f.title}</Text>
                    <Text style={ui.muted}>{[f.date, f.pages > 1 ? `${f.pages} pages` : ""].filter(Boolean).join(" · ")}</Text>
                    {f.notes || f.description ? (
                      <Text style={ui.body} numberOfLines={3}>
                        {f.notes || f.description}
                      </Text>
                    ) : null}
                  </View>
                </TouchableOpacity>
              ))}
              {uploadForm("document") ?? <Button quiet label="Add a document" onPress={() => choose("document")} />}

              <Text style={styles.heading}>Images</Text>
              <Text style={ui.muted}>Photos, gravestones, places.</Text>
              <View style={styles.grid}>
                {images.map((f) => (
                  <TouchableOpacity key={f.id} style={styles.tile} onPress={() => setFileId(f.id)}>
                    {thumb(f, styles.tileThumb)}
                    <Text style={ui.muted} numberOfLines={2}>
                      {f.title}
                      {f.date ? ` · ${f.date}` : ""}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              {uploadForm("image") ?? <Button quiet label="Add an image" onPress={() => choose("image")} />}
            </>
          )}
        </View>
      </ScrollView>
      {fileId !== null ? (
        <FileViewer
          tree={tree}
          personId={personId}
          fileId={fileId}
          baseUrl={baseUrl}
          token={token}
          onClose={() => {
            setFileId(null);
            reload();
          }}
          onOpenPerson={(id) => {
            setFileId(null);
            if (id === personId) reload();
            else onOpenPerson(id);
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  cover: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "#fff" },
  header: { padding: 12, borderBottomWidth: 1, borderBottomColor: "#eee" },
  page: { padding: 16, paddingBottom: 60, alignItems: "center" },
  column: { width: "100%", maxWidth: 760, gap: 10 },
  hero: { alignItems: "center", gap: 3, paddingBottom: 6 },
  portrait: { width: 112, height: 112, borderRadius: 56, marginBottom: 8 },
  initials: { backgroundColor: "#2c3e50", alignItems: "center", justifyContent: "center" },
  initialsText: { fontFamily: fonts.semiBold, color: "#fff", fontSize: 34 },
  name: { fontFamily: fonts.bold, fontSize: 28, textAlign: "center" },
  years: { fontFamily: fonts.medium, fontSize: 16, color: "#555" },
  family: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "center", gap: 8 },
  chip: { borderWidth: 1, borderColor: "#e3e3e3", borderRadius: 14, paddingHorizontal: 10, paddingVertical: 3 },
  heading: {
    fontFamily: fonts.bold,
    fontSize: 20,
    marginTop: 26,
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: "#eee",
  },
  form: { gap: 8, alignItems: "stretch" },
  writing: { minHeight: 160 },
  rating: { alignSelf: "stretch", maxWidth: 440 },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: 10, alignItems: "center" },
  entry: { flexDirection: "row", gap: 12 },
  when: { width: 92, paddingTop: 2, alignItems: "flex-end" },
  date: { fontFamily: fonts.semiBold, fontSize: 13, textAlign: "right" },
  what: { flex: 1, gap: 3, paddingBottom: 18 },
  entryTitle: { fontFamily: fonts.semiBold, fontSize: 16 },
  inline: { width: 140, height: 100, borderRadius: 6, marginVertical: 4 },
  card: { flexDirection: "row", gap: 12, borderWidth: 1, borderColor: "#eee", borderRadius: 10, padding: 10 },
  cardThumb: { width: 76, height: 96, borderRadius: 6 },
  noThumb: { backgroundColor: "#f0f0f0", alignItems: "center", justifyContent: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  tile: { width: 150, gap: 4 },
  tileThumb: { width: 150, height: 150, borderRadius: 8 },
  page1: { width: 110, gap: 3, alignItems: "center" },
  preview: { width: 110, height: 140, borderRadius: 6 },
});
