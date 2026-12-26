import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import type { Confidence, FamilyFact, FamilyPerson, FamilyTree, PersonMark } from "../api";
import { fonts } from "../theme";
import { factText, fullName, lifespan, siblingIds } from "../utils/familyTree";
import NameWithConfidence from "./Confidence";
import MarkToggles from "./MarkToggles";

interface Props {
  tree: FamilyTree;
  person: FamilyPerson;
  wide: boolean;
  summary: string;
  marks: PersonMark[];
  confidence: Confidence | undefined;
  isFocus: boolean;
  error: string | null;
  onOpenProfile: () => void;
  onCenter: () => void;
  onGoTo: (id: string) => void;
  onToggleMark: (mark: PersonMark, on: boolean) => void;
}

// The selected person, beside the chart on a computer and under it on a phone,
// where it stays short until opened up.
export default function PersonPanel(props: Props) {
  const { tree, person, wide, summary, confidence } = props;
  const [open, setOpen] = useState(false);
  const scroller = useRef<ScrollView>(null);
  useEffect(() => scroller.current?.scrollTo({ y: 0, animated: false }), [person.id]);
  const full = wide || open;

  const facts: [string, FamilyFact | undefined][] = [
    ["Born", person.birth],
    ["Died", person.death],
    ["Buried", person.burial],
  ];
  const known = facts.filter((f): f is [string, FamilyFact] => Boolean(f[1]));

  const relatives = (label: string, entries: { id: string; note?: string }[]) => {
    const found = entries.filter((e) => tree.people[e.id]);
    return found.length ? (
      <View style={styles.group}>
        <Text style={styles.label}>{label}</Text>
        <View style={styles.list}>
          {found.map(({ id, note }, i) => {
            const other = tree.people[id];
            const under = [lifespan(other), note].filter(Boolean).join(" · ");
            return (
              <TouchableOpacity key={id} onPress={() => props.onGoTo(id)} style={[styles.relative, i > 0 && styles.divided]}>
                <View style={styles.flex}>
                  <Text style={styles.relativeName}>{fullName(other)}</Text>
                  {under ? <Text style={styles.muted}>{under}</Text> : null}
                </View>
                <Ionicons name="chevron-forward" size={16} color="#bbb" />
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    ) : null;
  };

  return (
    <View style={wide ? styles.side : [styles.sheet, open && styles.sheetOpen]}>
      {wide ? null : (
        <TouchableOpacity
          onPress={() => setOpen(!open)}
          style={styles.handle}
          accessibilityLabel={open ? "Show less" : "Show more about this person"}
        >
          <Ionicons name={open ? "chevron-down" : "chevron-up"} size={18} color="#888" />
          <Text style={styles.muted}>{open ? "Less" : "More"}</Text>
        </TouchableOpacity>
      )}
      <ScrollView ref={scroller} contentContainerStyle={[styles.content, !wide && styles.contentNarrow]}>
        <View style={styles.header}>
          <NameWithConfidence
            key={person.id}
            name={fullName(person)}
            nameStyle={[styles.name, !wide && styles.nameNarrow]}
            confidence={confidence}
            hide={person.id === tree.rootId}
          >
            {[lifespan(person), person.title].filter(Boolean).length ? (
              <Text style={styles.years}>{[lifespan(person), person.title].filter(Boolean).join(" · ")}</Text>
            ) : null}
          </NameWithConfidence>
        </View>

        <View style={styles.actions}>
          <TouchableOpacity style={[styles.action, styles.primary]} onPress={props.onOpenProfile}>
            <Text style={styles.primaryText}>Open full profile</Text>
          </TouchableOpacity>
          {props.isFocus ? null : (
            <TouchableOpacity style={[styles.action, styles.secondary]} onPress={props.onCenter}>
              <Text style={styles.secondaryText}>Center here</Text>
            </TouchableOpacity>
          )}
        </View>
        {props.error ? <Text style={styles.error}>{props.error}</Text> : null}

        {full ? (
          <>
            {summary ? <Text style={styles.summary}>{summary}</Text> : null}
            {known.length ? (
              <View style={styles.facts}>
                {known.map(([label, fact]) => (
                  <View key={label} style={styles.fact}>
                    <Text style={styles.factLabel}>{label}</Text>
                    <Text style={styles.factText}>{factText(fact) || "Details unknown"}</Text>
                  </View>
                ))}
              </View>
            ) : null}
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
            {relatives("Siblings", siblingIds(tree, person.id).map((id) => ({ id })))}
            {relatives("Children", person.children.map((id) => ({ id })))}
            <View style={styles.group}>
              <Text style={styles.label}>Mark on the tree</Text>
              <MarkToggles marks={props.marks} onToggle={props.onToggleMark} />
            </View>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  side: { width: 340, borderLeftWidth: 1, borderLeftColor: "#eee", backgroundColor: "#fff" },
  // Sized to what's in it while closed, so both buttons are always in reach.
  sheet: { flexGrow: 0, flexShrink: 0, maxHeight: "48%", borderTopWidth: 1, borderTopColor: "#ddd", backgroundColor: "#fff" },
  sheetOpen: { height: "70%", maxHeight: "70%" },
  handle: { flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 6, paddingVertical: 6 },
  content: { padding: 16, gap: 14 },
  contentNarrow: { paddingTop: 0, paddingBottom: 14, gap: 10 },
  header: { gap: 2 },
  name: { fontFamily: fonts.bold, fontSize: 22 },
  nameNarrow: { fontSize: 18 },
  years: { fontFamily: fonts.medium, fontSize: 14, color: "#666" },
  actions: { flexDirection: "row", gap: 8 },
  action: { flex: 1, minHeight: 42, borderRadius: 10, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  primary: { backgroundColor: "#000" },
  secondary: { borderWidth: 1, borderColor: "#ddd" },
  primaryText: { fontFamily: fonts.semiBold, color: "#fff", fontSize: 14 },
  secondaryText: { fontFamily: fonts.semiBold, color: "#000", fontSize: 14 },
  summary: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 21, color: "#222" },
  facts: { backgroundColor: "#f7f7f7", borderRadius: 10, padding: 12, gap: 6 },
  fact: { flexDirection: "row", gap: 10 },
  factLabel: { width: 48, fontFamily: fonts.semiBold, fontSize: 13, color: "#888" },
  factText: { flex: 1, fontFamily: fonts.regular, fontSize: 13, color: "#222" },
  doubt: { fontFamily: fonts.medium, fontSize: 13, color: "#8e2a20", backgroundColor: "#fdf3f2", borderRadius: 8, padding: 10 },
  group: { gap: 6 },
  label: { fontFamily: fonts.semiBold, fontSize: 11, letterSpacing: 0.6, color: "#999", textTransform: "uppercase" },
  list: { borderWidth: 1, borderColor: "#eee", borderRadius: 10 },
  relative: { flexDirection: "row", alignItems: "center", minHeight: 48, paddingHorizontal: 12, paddingVertical: 6 },
  divided: { borderTopWidth: 1, borderTopColor: "#f0f0f0" },
  relativeName: { fontFamily: fonts.medium, fontSize: 14, color: "#111" },
  muted: { fontFamily: fonts.regular, color: "#777", fontSize: 12 },
  error: { fontFamily: fonts.regular, color: "#c0392b" },
});
