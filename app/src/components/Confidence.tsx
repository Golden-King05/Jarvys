import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle } from "react-native";
import type { Confidence } from "../api";
import { fonts } from "../theme";

const shade = (percent: number) => (percent >= 90 ? "#1e8449" : percent >= 70 ? "#a66a00" : "#c0392b");

interface Props {
  name: string;
  nameStyle: StyleProp<TextStyle>;
  confidence: Confidence | null | undefined;
  // The person the tree starts from needs no rating.
  hide?: boolean;
  center?: boolean;
  // Sits under the name, above the reason.
  children?: React.ReactNode;
}

// A name with how sure we are beside it. Hovering shows why on a computer;
// tapping pins the reason open anywhere.
export default function NameWithConfidence({ name, nameStyle, confidence, hide, center, children }: Props) {
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const color = confidence ? shade(confidence.percent) : "#999";
  return (
    <View style={[styles.wrap, center && styles.centered]}>
      <View style={[styles.row, center && styles.centeredRow]}>
        <Text style={[nameStyle, styles.name]}>{name}</Text>
        {hide ? null : (
          <Pressable
            onPress={() => setPinned(!pinned)}
            onHoverIn={() => setHovered(true)}
            onHoverOut={() => setHovered(false)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={confidence ? `${confidence.percent}% sure. Why?` : "Not checked yet"}
            style={[styles.pill, { borderColor: color }, pinned && { backgroundColor: color }]}
          >
            <Text style={[styles.pillText, { color: pinned ? "#fff" : color }]}>
              {confidence ? `${confidence.percent}%` : "?"}
            </Text>
          </Pressable>
        )}
      </View>
      {children}
      {!hide && (hovered || pinned) ? (
        <View style={[styles.card, { borderLeftColor: color }]}>
          <Text style={styles.heading}>
            {confidence ? `${confidence.percent}% sure this is the right person here` : "Not checked yet"}
          </Text>
          <Text style={styles.reason}>
            {confidence
              ? confidence.reason || "No reason was written down."
              : "Nobody has weighed the records for this person, so treat the tree as it was imported."}
          </Text>
          {confidence ? (
            <Text style={styles.by}>
              A judgement call, not a calculation. Rated by {confidence.author === "You" ? "you" : confidence.author}.
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  centered: { alignItems: "center" },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  centeredRow: { justifyContent: "center" },
  name: { flexShrink: 1 },
  pill: { borderWidth: 1.5, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 2, minWidth: 30, alignItems: "center" },
  pillText: { fontFamily: fonts.semiBold, fontSize: 12 },
  card: { alignSelf: "stretch", maxWidth: 440, backgroundColor: "#f7f7f7", borderLeftWidth: 3, borderRadius: 8, padding: 10, gap: 4 },
  heading: { fontFamily: fonts.semiBold, fontSize: 13, color: "#222" },
  reason: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 19, color: "#333" },
  by: { fontFamily: fonts.regular, fontSize: 11, color: "#888" },
});
