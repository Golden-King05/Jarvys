// The ☰ menu: the screens that don't need a tab of their own.
import React, { useRef, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { fonts } from "../theme";

const ITEMS = [
  { key: "inventory", label: "Scanner", icon: "barcode-outline" },
  { key: "tools", label: "Tools", icon: "construct-outline" },
  { key: "settings", label: "Settings", icon: "settings-outline" },
] as const;

export type MenuKey = (typeof ITEMS)[number]["key"];

export default function MainMenu({ current, onPick }: { current: string; onPick: (key: MenuKey) => void }) {
  const button = useRef<View>(null);
  const { width } = useWindowDimensions();
  const [at, setAt] = useState<{ top: number; right: number } | null>(null);
  const inMenu = ITEMS.some((i) => i.key === current);

  function open() {
    // Drop the list just under the button, wherever that is on this screen.
    button.current?.measureInWindow((x, y, w, h) => setAt({ top: y + h + 8, right: Math.max(8, width - x - w) }));
  }

  return (
    <>
      <TouchableOpacity onPress={open} hitSlop={10} accessibilityRole="button" accessibilityLabel="Menu">
        <View ref={button} collapsable={false}>
          <Ionicons name="menu" size={26} color={inMenu ? "#000" : "#888"} />
        </View>
      </TouchableOpacity>
      {at ? (
        <Modal visible transparent animationType="fade" onRequestClose={() => setAt(null)}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setAt(null)} accessibilityLabel="Close menu" />
          <View style={[styles.menu, at]}>
            {ITEMS.map((item) => (
              <TouchableOpacity
                key={item.key}
                style={[styles.item, current === item.key && styles.itemOn]}
                accessibilityRole="menuitem"
                onPress={() => {
                  setAt(null);
                  onPick(item.key);
                }}
              >
                <Ionicons name={item.icon} size={20} color="#000" />
                <Text style={current === item.key ? styles.labelOn : styles.label}>{item.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </Modal>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  menu: {
    position: "absolute",
    minWidth: 180,
    backgroundColor: "#fff",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#eee",
    paddingVertical: 6,
    shadowColor: "#000",
    shadowOpacity: 0.15,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  item: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  itemOn: { backgroundColor: "#f2f2f2" },
  label: { fontFamily: fonts.regular, fontSize: 16, color: "#000" },
  labelOn: { fontFamily: fonts.semiBold, fontSize: 16, color: "#000" },
});
