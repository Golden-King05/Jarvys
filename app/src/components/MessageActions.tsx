// Copy a reply, or have it read out.
import React, { useState } from "react";
import { Platform, Share, StyleSheet, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { speak } from "../voice";

export default function MessageActions({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    if (Platform.OS !== "web") return void Share.share({ message: text });
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // The browser refused; the text can still be selected by hand.
    }
  }

  return (
    <View style={styles.row}>
      <TouchableOpacity onPress={copy} hitSlop={8} accessibilityLabel="Copy this reply">
        <Ionicons name={copied ? "checkmark" : "copy-outline"} size={15} color={copied ? "#27ae60" : "#aaa"} />
      </TouchableOpacity>
      <TouchableOpacity onPress={() => speak(text)} hitSlop={8} accessibilityLabel="Read this reply aloud">
        <Ionicons name="volume-medium-outline" size={17} color="#aaa" />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 18, marginTop: -2, marginBottom: 12 },
});
