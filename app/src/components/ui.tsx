// Small shared pieces for the ancestor profile screens.
import React from "react";
import { StyleSheet, Text, TextInput, TouchableOpacity, type TextInputProps } from "react-native";
import { fonts } from "../theme";

export function Button({ label, onPress, quiet, disabled }: { label: string; onPress: () => void; quiet?: boolean; disabled?: boolean }) {
  return (
    <TouchableOpacity onPress={onPress} disabled={disabled} style={[ui.button, quiet && ui.quiet, disabled && ui.dim]}>
      <Text style={[ui.buttonText, quiet && ui.quietText]}>{label}</Text>
    </TouchableOpacity>
  );
}

export function Field(props: TextInputProps) {
  return (
    <TextInput
      placeholderTextColor="#999"
      {...props}
      style={[ui.field, props.multiline && ui.tall, props.style]}
    />
  );
}

export const ui = StyleSheet.create({
  button: { alignSelf: "flex-start", backgroundColor: "#000", borderRadius: 8, paddingHorizontal: 14, paddingVertical: 8 },
  quiet: { backgroundColor: "#fff", borderWidth: 1, borderColor: "#ddd" },
  dim: { opacity: 0.4 },
  buttonText: { fontFamily: fonts.semiBold, color: "#fff", fontSize: 14 },
  quietText: { color: "#000" },
  field: {
    borderWidth: 1,
    borderColor: "#ddd",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontFamily: fonts.regular,
    // Below 16px iOS Safari zooms the page on focus.
    fontSize: 16,
    backgroundColor: "#fff",
  },
  tall: { minHeight: 110, textAlignVertical: "top" },
  link: { fontFamily: fonts.medium, color: "#2471a3", fontSize: 14 },
  danger: { fontFamily: fonts.medium, color: "#c0392b", fontSize: 14 },
  muted: { fontFamily: fonts.regular, color: "#777", fontSize: 13 },
  body: { fontFamily: fonts.regular, color: "#222", fontSize: 15, lineHeight: 23 },
  error: { fontFamily: fonts.regular, color: "#c0392b" },
});
