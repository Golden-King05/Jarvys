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
import { api, type FamilyFact, type FamilyTree } from "../api";
import { useAuth } from "../AuthContext";
import FanChart, { fanChartSize } from "../components/FanChart";
import { fonts } from "../theme";
import { factText, fullName, lifespan } from "../utils/familyTree";
import { pickFileAsBase64 } from "../utils/pickFile";

const MIN_GENERATIONS = 3;
const MAX_GENERATIONS = 8;
const ZOOM_STEPS = [0.6, 0.8, 1, 1.3, 1.7, 2.2, 3];
const WIDE = 800;

export default function GenealogyScreen() {
  const { baseUrl, token } = useAuth();
  const [tree, setTree] = useState<FamilyTree | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [focusId, setFocusId] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [chosenGenerations, setGenerations] = useState<number | null>(null);
  const [zoom, setZoom] = useState(2);
  const [query, setQuery] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const sideways = useRef<ScrollView>(null);

  const show = useCallback((next: FamilyTree | null) => {
    setTree(next);
    setFocusId(next?.rootId ?? "");
    setSelectedId(next?.rootId ?? "");
  }, []);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      show((await api.getFamilyTree(baseUrl, token)).tree);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load your family tree.");
    } finally {
      setLoading(false);
    }
  }, [baseUrl, token, show]);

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
      show((await api.importFamilyTree(baseUrl, token, fileBase64)).tree);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't import that file.");
    } finally {
      setBusy(false);
    }
  }

  async function removeTree() {
    if (!token) return;
    if (!confirmRemove) {
      setConfirmRemove(true);
      return;
    }
    setConfirmRemove(false);
    setError(null);
    try {
      await api.deleteFamilyTree(baseUrl, token);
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
    setQuery("");
  }, []);

  // A second tap on the selected person moves them to the middle.
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const pressPerson = useCallback((id: string) => {
    if (selectedRef.current === id) setFocusId(id);
    else setSelectedId(id);
  }, []);

  const wide = size.width >= WIDE;
  const generations = chosenGenerations ?? (wide ? 5 : 3);
  const chart = fanChartSize(generations);
  // Fits the whole fan where that stays legible; otherwise it scrolls.
  const fitScale = viewport.width
    ? Math.max(0.6, Math.min(viewport.width / chart.width, viewport.height / chart.height, 1.4))
    : 1;
  const scale = fitScale * ZOOM_STEPS[zoom];
  const chartWidth = chart.width * scale;

  const centerChart = useCallback(() => {
    sideways.current?.scrollTo({ x: Math.max(0, (chartWidth - viewport.width) / 2), animated: false });
  }, [chartWidth, viewport.width]);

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

  const relatives = (label: string, entries: { id: string; note?: string }[]) =>
    entries.length ? (
      <View style={styles.section}>
        <Text style={styles.sectionLabel}>{label}</Text>
        {entries.map(({ id, note }) => {
          const other = tree.people[id];
          return other ? (
            <TouchableOpacity key={id} onPress={() => goTo(id)} style={styles.relative}>
              <Text style={styles.link}>
                {fullName(other)}
                <Text style={styles.muted}>{lifespan(other) ? `  ${lifespan(other)}` : ""}</Text>
              </Text>
              {note ? <Text style={styles.muted}>{note}</Text> : null}
            </TouchableOpacity>
          ) : null;
        })}
      </View>
    ) : null;

  const factRow = (label: string, fact: FamilyFact | undefined) =>
    fact ? (
      <Text style={styles.fact}>
        <Text style={styles.factLabel}>{label} </Text>
        {factText(fact) || "details unknown"}
      </Text>
    ) : null;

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

  return (
    // The key makes this a new element rather than the reused loading view: on
    // web, onLayout added to an already mounted view never fires.
    <View key="tree" style={styles.flex} onLayout={measure(setSize)}>
      <View style={styles.toolbar}>
        <TextInput
          style={styles.search}
          value={query}
          onChangeText={setQuery}
          placeholder="Find a person"
          placeholderTextColor="#999"
          autoCorrect={false}
        />
        {stepper(
          "Generations",
          String(generations),
          () => setGenerations(generations - 1),
          () => setGenerations(generations + 1),
          generations <= MIN_GENERATIONS,
          generations >= MAX_GENERATIONS
        )}
        {stepper(
          "Zoom",
          `${Math.round(ZOOM_STEPS[zoom] * 100)}%`,
          () => setZoom(zoom - 1),
          () => setZoom(zoom + 1),
          zoom === 0,
          zoom === ZOOM_STEPS.length - 1
        )}
        {focusId !== tree.rootId ? (
          <TouchableOpacity onPress={() => goTo(tree.rootId)}>
            <Text style={styles.link}>Back to start</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={[styles.flex, wide && styles.row]}>
        <View style={styles.flex} onLayout={measure(setViewport)}>
          <ScrollView>
            <ScrollView
              ref={sideways}
              horizontal
              contentContainerStyle={styles.chartHolder}
              onContentSizeChange={centerChart}
            >
              <FanChart
                tree={tree}
                focusId={focusId}
                generations={generations}
                selectedId={selectedId}
                scale={scale}
                onPressPerson={pressPerson}
              />
            </ScrollView>
          </ScrollView>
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

        <ScrollView style={wide ? styles.sidePanel : styles.bottomPanel} contentContainerStyle={styles.panelContent}>
          <Text style={styles.name}>{fullName(person)}</Text>
          {person.title ? <Text style={styles.muted}>{person.title}</Text> : null}
          {person.id !== focusId ? (
            <TouchableOpacity style={styles.primary} onPress={() => setFocusId(person.id)}>
              <Text style={styles.primaryText}>Center chart here</Text>
            </TouchableOpacity>
          ) : null}
          {factRow("Born", person.birth)}
          {factRow("Died", person.death)}
          {factRow("Buried", person.burial)}
          {person.doubts?.map((d) => (
            <Text key={d.text} style={styles.doubt}>
              Check this link: {d.text}
            </Text>
          ))}
          {relatives(
            "Parents",
            [person.father, person.mother].filter((id): id is string => Boolean(id)).map((id) => ({ id }))
          )}
          {relatives(
            "Married",
            person.spouses.map((s) => ({
              id: s.id,
              note: [s.married ? factText(s.married) : "", s.divorced ? "divorced" : ""].filter(Boolean).join(" · "),
            }))
          )}
          {relatives("Children", person.children.map((id) => ({ id })))}

          <View style={styles.footer}>
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <Text style={styles.muted}>{Object.keys(tree.people).length.toLocaleString()} people in your tree</Text>
            <TouchableOpacity onPress={importFile} disabled={busy}>
              <Text style={styles.link}>{busy ? "Importing..." : "Replace with a newer file"}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={removeTree}>
              <Text style={styles.danger}>{confirmRemove ? "Tap again to remove your tree" : "Remove tree"}</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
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
  danger: { fontFamily: fonts.medium, color: "#c0392b", fontSize: 14 },
  muted: { fontFamily: fonts.regular, color: "#777", fontSize: 13 },
  toolbar: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: 16,
    rowGap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#eee",
  },
  search: {
    flexGrow: 1,
    flexBasis: 180,
    maxWidth: 320,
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
  step: { borderWidth: 1, borderColor: "#ddd", borderRadius: 6, padding: 4 },
  stepValue: { fontFamily: fonts.medium, fontSize: 13, minWidth: 34, textAlign: "center" },
  chartHolder: { minWidth: "100%", justifyContent: "center" },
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
  sidePanel: { flexGrow: 0, width: 320, borderLeftWidth: 1, borderLeftColor: "#eee" },
  bottomPanel: { flexGrow: 0, maxHeight: "40%", borderTopWidth: 1, borderTopColor: "#eee" },
  panelContent: { padding: 14, gap: 6 },
  name: { fontFamily: fonts.bold, fontSize: 18 },
  fact: { fontFamily: fonts.regular, fontSize: 14, color: "#222" },
  factLabel: { fontFamily: fonts.semiBold },
  doubt: { fontFamily: fonts.medium, fontSize: 13, color: "#b35c00" },
  section: { marginTop: 8, gap: 4 },
  sectionLabel: { fontFamily: fonts.semiBold, fontSize: 12, color: "#999", textTransform: "uppercase" },
  relative: { paddingVertical: 3 },
  footer: { marginTop: 18, gap: 10, alignItems: "flex-start" },
});
