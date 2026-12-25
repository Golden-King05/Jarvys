import React, { useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { fonts } from "../theme";
import { Field, ui } from "./ui";

interface Props {
  // The quiet link that starts it.
  label: string;
  // What will be lost, in plain words.
  warning: string;
  action: string;
  onConfirm: () => unknown;
  // For the things that can't be got back: has to be typed first.
  word?: string;
  disabled?: boolean;
}

// Anything that throws work away takes two steps, and the second button sits
// somewhere else, so a double tap lands on "Keep it".
export default function ConfirmAction({ label, warning, action, onConfirm, word, disabled }: Props) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const close = () => {
    setOpen(false);
    setTyped("");
  };
  if (!open) {
    return (
      <TouchableOpacity onPress={() => setOpen(true)} disabled={disabled} style={styles.trigger}>
        <Text style={[ui.muted, styles.triggerText]}>{label}…</Text>
      </TouchableOpacity>
    );
  }
  const ready = !disabled && (!word || typed.trim().toUpperCase() === word);
  return (
    <View style={styles.box}>
      <Text style={styles.warning}>{warning}</Text>
      {word ? (
        <Field
          value={typed}
          onChangeText={setTyped}
          placeholder={`Type ${word} to confirm`}
          autoCapitalize="characters"
          autoCorrect={false}
        />
      ) : null}
      <View style={styles.buttons}>
        <TouchableOpacity onPress={close} style={[styles.button, styles.keep]}>
          <Text style={styles.keepText}>Keep it</Text>
        </TouchableOpacity>
        <TouchableOpacity
          disabled={!ready}
          onPress={() => {
            close();
            onConfirm();
          }}
          style={[styles.button, styles.remove, !ready && styles.dim]}
        >
          <Text style={styles.removeText}>{action}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  trigger: { alignSelf: "flex-start", paddingVertical: 6 },
  triggerText: { textDecorationLine: "underline" },
  box: { alignSelf: "stretch", width: "100%", borderWidth: 1, borderColor: "#f1c0ba", backgroundColor: "#fdf3f2", borderRadius: 10, padding: 12, gap: 10 },
  warning: { fontFamily: fonts.medium, fontSize: 14, color: "#5b1a13" },
  buttons: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 10 },
  button: { borderRadius: 8, paddingHorizontal: 14, paddingVertical: 10 },
  keep: { backgroundColor: "#000" },
  keepText: { fontFamily: fonts.semiBold, fontSize: 14, color: "#fff" },
  remove: { borderWidth: 1, borderColor: "#c0392b", backgroundColor: "#fff" },
  removeText: { fontFamily: fonts.semiBold, fontSize: 14, color: "#c0392b" },
  dim: { opacity: 0.35 },
});
