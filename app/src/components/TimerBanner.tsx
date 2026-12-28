// Shows a running timer wherever you are in the app.
import React from "react";
import { StyleSheet, Text, TouchableOpacity } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { fonts } from "../theme";
import { clockText, useTimer } from "../utils/timer";

export default function TimerBanner({ onOpen }: { onOpen: () => void }) {
  const state = useTimer();
  if (state.left === null && !state.rang) return null;
  return (
    <TouchableOpacity style={[styles.banner, state.rang && styles.rang]} onPress={onOpen} accessibilityRole="button">
      <Ionicons name="timer-outline" size={16} color="#fff" />
      <Text style={styles.text}>
        {state.rang ? "Time’s up" : clockText(state.left!)}
        {state.label ? ` · ${state.label}` : ""}
        {!state.rang && !state.running ? " (paused)" : ""}
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  banner: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, backgroundColor: "#000", paddingVertical: 6 },
  rang: { backgroundColor: "#c0392b" },
  text: { fontFamily: fonts.semiBold, color: "#fff", fontSize: 13 },
});
