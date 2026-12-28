// Handy tools, picked from a grid.
import React, { useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { kit, Screen } from "../components/kit";
import { ui } from "../components/ui";
import { fonts } from "../theme";
import ConvertTool from "../components/tools/ConvertTool";
import { CombineTool, SplitTool } from "../components/tools/PdfTools";
import PictureTool from "../components/tools/PictureTool";
import { Calculator, DateTool, UnitTool } from "../components/tools/MathTools";
import TimerTool from "../components/tools/TimerTool";
import { PasswordTool, QrTool, WordTool } from "../components/tools/MakerTools";

const TOOLS = [
  { key: "convert", label: "Convert files", icon: "swap-horizontal-outline", View: ConvertTool },
  { key: "combine", label: "Join into a PDF", icon: "documents-outline", View: CombineTool },
  { key: "split", label: "Pick PDF pages", icon: "cut-outline", View: SplitTool },
  { key: "picture", label: "Shrink a picture", icon: "image-outline", View: PictureTool },
  { key: "calculator", label: "Calculator", icon: "calculator-outline", View: Calculator },
  { key: "units", label: "Units and money", icon: "scale-outline", View: UnitTool },
  { key: "timer", label: "Timer", icon: "timer-outline", View: TimerTool },
  { key: "dates", label: "Date math", icon: "calendar-outline", View: DateTool },
  { key: "qr", label: "QR code", icon: "qr-code-outline", View: QrTool },
  { key: "password", label: "Password maker", icon: "key-outline", View: PasswordTool },
  { key: "words", label: "Word count", icon: "text-outline", View: WordTool },
] as const;

export type ToolKey = (typeof TOOLS)[number]["key"];

export default function ToolsScreen({ tool, onPick }: { tool: ToolKey | null; onPick: (tool: ToolKey | null) => void }) {
  const current = TOOLS.find((t) => t.key === tool);
  if (current) {
    return (
      <Screen title={current.label} key={current.key}>
        <TouchableOpacity style={styles.back} onPress={() => onPick(null)} accessibilityRole="button">
          <Ionicons name="chevron-back" size={18} color="#2471a3" />
          <Text style={ui.link}>All tools</Text>
        </TouchableOpacity>
        <current.View />
      </Screen>
    );
  }
  return (
    <Screen title="Tools">
      <View style={styles.grid}>
        {TOOLS.map((t) => (
          <TouchableOpacity key={t.key} style={styles.tile} onPress={() => onPick(t.key)} accessibilityRole="button">
            <Ionicons name={t.icon} size={28} color="#000" />
            <Text style={styles.label}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <Text style={[ui.muted, kit.empty]}>You can also attach a file in Chat and just ask.</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  tile: { width: "47.5%", flexGrow: 1, maxWidth: 210, borderWidth: 1, borderColor: "#eee", borderRadius: 14, padding: 16, gap: 8 },
  label: { fontFamily: fonts.medium, fontSize: 14, color: "#000" },
  back: { flexDirection: "row", alignItems: "center", gap: 2, marginTop: -6, marginBottom: 12, alignSelf: "flex-start" },
});
