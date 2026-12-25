import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import type { PersonMark } from "../api";
import { fonts } from "../theme";
import { MARKS } from "../utils/marks";

// The two ways to make someone stand out on the tree.
export default function MarkToggles({ marks, onToggle }: { marks: PersonMark[]; onToggle: (mark: PersonMark, on: boolean) => void }) {
  return (
    <View style={styles.row}>
      {MARKS.map(({ id, label, color }) => {
        const on = marks.includes(id);
        return (
          <TouchableOpacity
            key={id}
            onPress={() => onToggle(id, !on)}
            accessibilityState={{ selected: on }}
            style={[styles.chip, { borderColor: color }, on && { backgroundColor: color }]}
          >
            <Ionicons name={on ? "star" : "star-outline"} size={14} color={on ? "#fff" : color} />
            <Text style={[styles.text, on && styles.textOn]}>{label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { flexDirection: "row", alignItems: "center", gap: 5, borderWidth: 2, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4 },
  text: { fontFamily: fonts.medium, fontSize: 13, color: "#222" },
  textOn: { color: "#fff" },
});
