import { Ionicons } from "@expo/vector-icons";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  LayoutChangeEvent,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { api, type Confidence, type FamilyTree, type FamilyTreeView, type PersonMark } from "../api";
import { useAuth } from "../AuthContext";
import FanChart from "../components/FanChart";
import PanView from "../components/PanView";
import PersonPanel from "../components/PersonPanel";
import PersonProfile from "../components/PersonProfile";
import TreeSettings from "../components/TreeSettings";
import { fonts } from "../theme";
import { fullName, lifespan } from "../utils/familyTree";
import { buildFanLayout, deepestLine } from "../utils/fanLayout";
import { pickFileAsBase64 } from "../utils/pickFile";

const MIN_GENERATIONS = 3;
const ZOOM_STEP = 1.3;
const MAX_SCALE = 2.5;
// Browsers, phones especially, struggle to paint a drawing much wider than this.
const MAX_DRAWN_WIDTH = 16000;
const WIDE = 800;
// The account Claude signs in with when the owner turns its access on.
const HELPER_EMAIL = "claude-test@example.com";

export default function GenealogyScreen() {
  const { baseUrl, token } = useAuth();
  const [tree, setTree] = useState<FamilyTree | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [focusId, setFocusId] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [chosenGenerations, setGenerations] = useState<number | null>(null);
  // Relative to the scale the chart opens at.
  const [zoom, setZoom] = useState(1);
  const [access, setAccess] = useState<Pick<FamilyTreeView, "helperEmail" | "jarvysAccess" | "changes">>({
    helperEmail: null,
    jarvysAccess: false,
    changes: [],
  });
  const [marks, setMarks] = useState<Record<string, PersonMark[]>>({});
  const [showSpouses, setShowSpouses] = useState(false);
  const [spouseIndex, setSpouseIndex] = useState(0);
  const [query, setQuery] = useState("");
  const [settings, setSettings] = useState(false);
  const [confidence, setConfidence] = useState<Record<string, Confidence>>({});
  const [profileId, setProfileId] = useState<string | null>(null);
  const [summary, setSummary] = useState("");
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [viewport, setViewport] = useState({ width: 0, height: 0 });

  const show = useCallback((next: FamilyTree | null) => {
    setTree(next);
    setFocusId(next?.rootId ?? "");
    setSelectedId(next?.rootId ?? "");
    setSpouseIndex(0);
  }, []);

  // Applies a change that leaves you looking at the same person.
  const apply = useCallback((view: FamilyTreeView) => {
    setTree(view.tree);
    // Undoing an added person can remove whoever was in the middle.
    setFocusId((id) => (view.tree?.people[id] ? id : (view.tree?.rootId ?? "")));
    setAccess({ helperEmail: view.helperEmail, jarvysAccess: view.jarvysAccess, changes: view.changes });
    setMarks(view.marks ?? {});
    setConfidence(view.confidence ?? {});
  }, []);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const view = await api.getFamilyTree(baseUrl, token);
      show(view.tree);
      apply(view);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load your family tree.");
    } finally {
      setLoading(false);
    }
  }, [baseUrl, token, show, apply]);

  useEffect(() => {
    load();
  }, [load]);

  async function importFile() {
    if (!token) return;
    setError(null);
    try {
      const fileBase64 = await pickFileAsBase64();
      if (fileBase64 === null) return;
      setBusy(true);
      const view = await api.importFamilyTree(baseUrl, token, fileBase64);
      show(view.tree);
      apply(view);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't import that file.");
    } finally {
      setBusy(false);
    }
  }

  async function run(action: (token: string) => Promise<FamilyTreeView>) {
    if (!token) return;
    setError(null);
    setBusy(true);
    try {
      apply(await action(token));
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work.");
    } finally {
      setBusy(false);
    }
  }

  async function removeTree() {
    if (!token) return;
    setError(null);
    try {
      await api.deleteFamilyTree(baseUrl, token);
      setSettings(false);
      show(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't remove your family tree.");
    }
  }

  const matches = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!tree || words.length === 0) return [];
    return Object.values(tree.people)
      .filter((p) => {
        const name = fullName(p).toLowerCase();
        return words.every((w) => name.includes(w));
      })
      .slice(0, 25);
  }, [tree, query]);

  const goTo = useCallback((id: string) => {
    setFocusId(id);
    setSelectedId(id);
    setSpouseIndex(0);
    setQuery("");
  }, []);

  // A second tap on the selected person moves them to the middle.
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const pressPerson = useCallback((id: string) => {
    if (selectedRef.current === id) {
      setFocusId(id);
      setSpouseIndex(0);
    } else setSelectedId(id);
  }, []);

  const wide = size.width >= WIDE;
  const focus = tree?.people[focusId];
  const spouses = focus?.spouses ?? [];
  const spouseId = showSpouses ? spouses[spouseIndex % Math.max(spouses.length, 1)]?.id : undefined;
  const deepest = useMemo(
    () => (tree ? Math.max(MIN_GENERATIONS, deepestLine(tree, focusId), deepestLine(tree, spouseId)) : MIN_GENERATIONS),
    [tree, focusId, spouseId]
  );
  // Infinity means "all", whatever that is for the person in the middle.
  const generations = Math.min(chosenGenerations ?? (wide ? 5 : 3), deepest);
  const layout = useMemo(
    () => (tree ? buildFanLayout(tree, focusId, spouseId, generations) : null),
    [tree, focusId, spouseId, generations]
  );

  // Opens with the whole fan where that stays legible; otherwise it overflows.
  let base = 1;
  let whole = 1;
  if (layout && viewport.width) {
    whole = Math.min(viewport.width / layout.width, viewport.height / layout.height);
    base = Math.max(0.6, Math.min(whole, 1.4));
  }
  const largest = layout ? Math.min(MAX_SCALE, MAX_DRAWN_WIDTH / layout.width) : MAX_SCALE;
  const limit = (scale: number) => Math.min(largest, Math.max(Math.min(whole, base) * 0.8, scale));
  const scale = limit(base * zoom);

  const zoomLimits = useRef({ base, limit });
  zoomLimits.current = { base, limit };
  const zoomBy = useCallback((factor: number) => {
    const { base, limit } = zoomLimits.current;
    setZoom((z) => limit(limit(base * z) * factor) / base);
  }, []);

  useEffect(() => setZoom(1), [focusId, spouseId, generations]);

  async function toggleMark(id: string, mark: PersonMark, on: boolean) {
    if (!token) return;
    setError(null);
    try {
      const profile = await api.setPersonMark(baseUrl, token, id, mark, on);
      setMarks((m) => ({ ...m, [id]: profile.marks }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save that marker.");
    }
  }

  // The short note shown beside the chart, re-read when a profile closes.
  useEffect(() => {
    setSummary("");
    if (!token || !selectedId || profileId) return;
    let gone = false;
    api
      .getPersonProfile(baseUrl, token, selectedId)
      .then((p) => {
        if (gone) return;
        setSummary(p.summary);
        // Picks up a marker changed on the profile.
        setMarks((m) => ({ ...m, [selectedId]: p.marks ?? [] }));
        setConfidence(({ [selectedId]: _, ...rest }) => (p.confidence ? { ...rest, [selectedId]: p.confidence } : rest));
      })
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [baseUrl, token, selectedId, profileId]);

  // A hidden tab measures as zero, which shouldn't replace the real size.
  const measure = (set: (s: { width: number; height: number }) => void) => (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) set({ width, height });
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }

  if (!tree) {
    return (
      <View style={styles.center}>
        <Ionicons name="git-network-outline" size={40} color="#888" />
        <Text style={styles.heading}>Your family tree</Text>
        <Text style={styles.intro}>
          Import a GEDCOM file (.ged), such as a tree exported from Ancestry. It's stored privately with your account.
        </Text>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <TouchableOpacity style={styles.primary} onPress={importFile} disabled={busy}>
          <Text style={styles.primaryText}>{busy ? "Importing..." : "Import file"}</Text>
        </TouchableOpacity>
        {error ? (
          <TouchableOpacity onPress={load}>
            <Text style={styles.link}>Try loading again</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    );
  }

  const person = tree.people[selectedId] ?? tree.people[tree.rootId];

  const toggle = (label: string, on: boolean, press: () => void) => (
    <TouchableOpacity onPress={press} style={[styles.toggle, on && styles.toggleOn]} accessibilityState={{ selected: on }}>
      <Text style={[styles.toggleText, on && styles.toggleTextOn]}>{label}</Text>
    </TouchableOpacity>
  );

  const spouse = spouseId ? tree.people[spouseId] : undefined;
  let spouseNote = "";
  if (showSpouses && !spouse) spouseNote = `No spouse is listed for ${fullName(focus ?? person)}.`;
  else if (spouse && !spouse.father && !spouse.mother) spouseNote = `No parents are listed for ${fullName(spouse)}.`;

  const stepper = (label: string, value: string, less: () => void, more: () => void, atMin: boolean, atMax: boolean) => (
    <View style={styles.stepper}>
      <Text style={styles.muted}>{label}</Text>
      <TouchableOpacity onPress={less} disabled={atMin} style={styles.step} accessibilityLabel={`Less ${label}`}>
        <Ionicons name="remove" size={18} color={atMin ? "#ccc" : "#000"} />
      </TouchableOpacity>
      <Text style={styles.stepValue}>{value}</Text>
      <TouchableOpacity onPress={more} disabled={atMax} style={styles.step} accessibilityLabel={`More ${label}`}>
        <Ionicons name="add" size={18} color={atMax ? "#ccc" : "#000"} />
      </TouchableOpacity>
    </View>
  );

  const settingsButton = (
    <TouchableOpacity onPress={() => setSettings(true)} style={styles.gear} accessibilityLabel="Tree settings">
      <Ionicons name="settings-outline" size={22} color="#000" />
    </TouchableOpacity>
  );

  return (
    // The key makes this a new element rather than the reused loading view: on
    // web, onLayout added to an already mounted view never fires.
    <View key="tree" style={styles.flex} onLayout={measure(setSize)}>
      <View style={[styles.toolbar, wide && styles.toolbarWide]}>
        <View style={[styles.searchRow, wide && styles.searchRowWide]}>
          <TextInput
            style={styles.search}
            value={query}
            onChangeText={setQuery}
            placeholder="Find a person"
            placeholderTextColor="#999"
            autoCorrect={false}
          />
          {wide ? null : settingsButton}
        </View>
        {/* One row that slides on a phone, so the chart keeps the height. */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          style={wide && styles.flex}
          contentContainerStyle={styles.controls}
        >
          {focusId !== tree.rootId ? (
            <TouchableOpacity onPress={() => goTo(tree.rootId)}>
              <Text style={styles.link}>Back to start</Text>
            </TouchableOpacity>
          ) : null}
          {stepper(
            "Generations",
            String(generations),
            () => setGenerations(generations - 1),
            () => setGenerations(generations + 1),
            generations <= MIN_GENERATIONS,
            generations >= deepest
          )}
          {toggle("All", generations === deepest, () => setGenerations(generations === deepest ? null : Infinity))}
          {toggle("Spouses", showSpouses, () => setShowSpouses(!showSpouses))}
          {spouseId && spouses.length > 1 ? (
            <TouchableOpacity onPress={() => setSpouseIndex(spouseIndex + 1)}>
              <Text style={styles.link}>Next spouse</Text>
            </TouchableOpacity>
          ) : null}
          {stepper(
            "Zoom",
            `${Math.round((scale / base) * 100)}%`,
            () => zoomBy(1 / ZOOM_STEP),
            () => zoomBy(ZOOM_STEP),
            scale <= limit(0),
            scale >= largest
          )}
          {toggle("Fit", Math.abs(scale - whole) < 0.001, () => setZoom(whole / base))}
        </ScrollView>
        {wide ? settingsButton : null}
      </View>

      <View style={[styles.flex, wide && styles.row]}>
        <View style={[styles.flex, styles.clip]} onLayout={measure(setViewport)}>
          {layout ? (
            <PanView
              width={layout.width * scale}
              height={layout.height * scale}
              focusX={layout.center * scale}
              focusY={layout.center * scale}
              resetKey={`${focusId}|${spouseId}|${generations}`}
              viewport={viewport}
              onZoom={zoomBy}
            >
              <FanChart
                tree={tree}
                marks={marks}
                layout={layout}
                focusId={focusId}
                spouseId={spouseId}
                selectedId={selectedId}
                scale={scale}
                onPressPerson={pressPerson}
              />
            </PanView>
          ) : null}
          {spouseNote ? <Text style={styles.note}>{spouseNote}</Text> : null}
          {matches.length > 0 ? (
            <ScrollView style={styles.results} keyboardShouldPersistTaps="handled">
              {matches.map((m) => (
                <TouchableOpacity key={m.id} style={styles.result} onPress={() => goTo(m.id)}>
                  <Text style={styles.resultName}>{fullName(m)}</Text>
                  <Text style={styles.muted}>{lifespan(m)}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          ) : null}
        </View>

        <PersonPanel
          tree={tree}
          person={person}
          wide={wide}
          summary={summary}
          marks={marks[person.id] ?? []}
          confidence={confidence[person.id]}
          isFocus={person.id === focusId}
          error={error}
          onOpenProfile={() => setProfileId(person.id)}
          onCenter={() => setFocusId(person.id)}
          onGoTo={goTo}
          onToggleMark={(mark, on) => toggleMark(person.id, mark, on)}
        />
      </View>
      {settings && token ? (
        <TreeSettings
          access={access}
          people={Object.keys(tree.people).length}
          busy={busy}
          error={error}
          onClose={() => setSettings(false)}
          onHelper={() => run((t) => api.setFamilyTreeHelper(baseUrl, t, access.helperEmail ? null : HELPER_EMAIL))}
          onJarvys={() => run((t) => api.setJarvysTreeAccess(baseUrl, t, !access.jarvysAccess))}
          onUndo={() => run((t) => api.undoFamilyTreeChange(baseUrl, t))}
          onRefresh={() => run((t) => api.getFamilyTree(baseUrl, t))}
          onReplace={importFile}
          onRemove={removeTree}
        />
      ) : null}
      {profileId && token && tree.people[profileId] ? (
        <PersonProfile
          tree={tree}
          personId={profileId}
          baseUrl={baseUrl}
          token={token}
          onClose={() => setProfileId(null)}
          onOpenPerson={(id) => {
            setSelectedId(id);
            setProfileId(id);
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  clip: { overflow: "hidden" },
  row: { flexDirection: "row" },
  center: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24, gap: 12 },
  heading: { fontFamily: fonts.semiBold, fontSize: 20 },
  intro: { fontFamily: fonts.regular, fontSize: 15, color: "#555", textAlign: "center", maxWidth: 360 },
  error: { fontFamily: fonts.regular, color: "#c0392b", textAlign: "center" },
  primary: {
    alignSelf: "center",
    backgroundColor: "#000",
    borderRadius: 8,
    paddingHorizontal: 18,
    paddingVertical: 10,
    marginVertical: 4,
  },
  primaryText: { fontFamily: fonts.semiBold, color: "#fff", fontSize: 15 },
  link: { fontFamily: fonts.medium, color: "#2471a3", fontSize: 14 },
  muted: { fontFamily: fonts.regular, color: "#777", fontSize: 13 },
  toolbar: { paddingHorizontal: 12, paddingVertical: 8, gap: 8, borderBottomWidth: 1, borderBottomColor: "#eee" },
  toolbarWide: { flexDirection: "row", alignItems: "center", gap: 16 },
  searchRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  searchRowWide: { width: 260 },
  controls: { alignItems: "center", gap: 14 },
  gear: { padding: 6 },
  search: {
    flex: 1,
    minWidth: 0,
    borderWidth: 1,
    borderColor: "#ddd",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontFamily: fonts.regular,
    // Below 16px iOS Safari zooms the page on focus.
    fontSize: 16,
  },
  stepper: { flexDirection: "row", alignItems: "center", gap: 4 },
  step: { borderWidth: 1, borderColor: "#ddd", borderRadius: 8, width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  stepValue: { fontFamily: fonts.medium, fontSize: 13, minWidth: 34, textAlign: "center" },
  toggle: { borderWidth: 1, borderColor: "#ddd", borderRadius: 8, minHeight: 32, paddingHorizontal: 12, justifyContent: "center" },
  toggleOn: { backgroundColor: "#000", borderColor: "#000" },
  toggleText: { fontFamily: fonts.medium, fontSize: 13, color: "#000" },
  toggleTextOn: { color: "#fff" },
  note: {
    position: "absolute",
    bottom: 6,
    alignSelf: "center",
    backgroundColor: "#fff",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    fontFamily: fonts.regular,
    fontSize: 13,
    color: "#555",
  },
  results: {
    position: "absolute",
    top: 0,
    left: 12,
    right: 12,
    maxWidth: 360,
    maxHeight: 280,
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#ddd",
    borderRadius: 8,
  },
  result: { paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: "#f0f0f0" },
  resultName: { fontFamily: fonts.medium, fontSize: 14 },
});
