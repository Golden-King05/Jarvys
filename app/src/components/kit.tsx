// The building blocks of the everyday screens, so they all look alike.
import React from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View, type StyleProp, type ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { fonts } from "../theme";
import { ui } from "./ui";

export function Screen({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <ScrollView style={kit.screen} contentContainerStyle={kit.content} keyboardShouldPersistTaps="handled">
      <View style={kit.column}>
        <Text style={kit.title} accessibilityRole="header">
          {title}
        </Text>
        {children}
      </View>
    </ScrollView>
  );
}

export function Card({ title, action, onAction, children }: { title?: string; action?: string; onAction?: () => void; children: React.ReactNode }) {
  return (
    <View style={kit.card}>
      {title ? (
        <View style={kit.cardHead}>
          <Text style={kit.cardTitle}>{title}</Text>
          {action ? (
            <TouchableOpacity onPress={onAction} hitSlop={10}>
              <Text style={ui.link}>{action}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}
      {children}
    </View>
  );
}

export function Chips<T extends string>({ options, value, onPick, labels }: { options: readonly T[]; value: T; onPick: (v: T) => void; labels?: Partial<Record<T, string>> }) {
  return (
    <View style={kit.chips}>
      {options.map((o) => (
        <Chip key={o} label={labels?.[o] ?? o} on={o === value} onPress={() => onPick(o)} />
      ))}
    </View>
  );
}

export function Chip({ label, on, onPress }: { label: string; on?: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity style={[kit.chip, on && kit.chipOn]} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: !!on }}>
      <Text style={[kit.chipText, on && kit.chipTextOn]}>{label}</Text>
    </TouchableOpacity>
  );
}

export function Tick({ on, onPress, label }: { on: boolean; onPress: () => void; label: string }) {
  return (
    <TouchableOpacity onPress={onPress} hitSlop={8} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={label}>
      <Ionicons name={on ? "checkmark-circle" : "ellipse-outline"} size={26} color={on ? "#27ae60" : "#bbb"} />
    </TouchableOpacity>
  );
}

export function Bar({ part, color = "#000", style }: { part: number; color?: string; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[kit.track, style]}>
      <View style={[kit.fill, { width: `${Math.max(0, Math.min(1, part || 0)) * 100}%`, backgroundColor: color }]} />
    </View>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <Text style={kit.empty}>{children}</Text>;
}

export function Loading() {
  return <ActivityIndicator style={{ marginVertical: 16 }} />;
}

export function Problem({ text }: { text: string }) {
  return text ? <Text style={[ui.error, { marginBottom: 8 }]}>{text}</Text> : null;
}

export const kit = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, paddingBottom: 48, alignItems: "center" },
  column: { width: "100%", maxWidth: 640 },
  title: { fontFamily: fonts.bold, fontSize: 24, color: "#000", marginBottom: 12 },
  card: { borderWidth: 1, borderColor: "#eee", borderRadius: 14, padding: 14, marginBottom: 12, backgroundColor: "#fff" },
  cardHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8, gap: 8 },
  cardTitle: { fontFamily: fonts.semiBold, fontSize: 16, color: "#000", flexShrink: 1 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 12 },
  chip: { borderWidth: 1, borderColor: "#ddd", borderRadius: 18, paddingHorizontal: 14, paddingVertical: 7 },
  chipOn: { backgroundColor: "#000", borderColor: "#000" },
  chipText: { fontFamily: fonts.medium, fontSize: 14, color: "#333" },
  chipTextOn: { color: "#fff" },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8 },
  line: { borderTopWidth: 1, borderTopColor: "#f2f2f2" },
  grow: { flex: 1, minWidth: 0 },
  text: { fontFamily: fonts.regular, fontSize: 15, color: "#222" },
  strong: { fontFamily: fonts.semiBold, fontSize: 15, color: "#000" },
  struck: { textDecorationLine: "line-through", color: "#999" },
  late: { color: "#c0392b" },
  empty: { fontFamily: fonts.regular, fontSize: 14, color: "#888", paddingVertical: 6 },
  track: { height: 8, borderRadius: 4, backgroundColor: "#eee", overflow: "hidden" },
  fill: { height: 8, borderRadius: 4 },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: 10, alignItems: "center", marginTop: 10 },
  addRow: { flexDirection: "row", gap: 8, marginBottom: 6 },
});
