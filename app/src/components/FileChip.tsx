// A file in the chat: tap it to save a copy to this device.
import React, { useState } from "react";
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { api, type ChatFile } from "../api";
import { useAuth } from "../AuthContext";
import { fonts } from "../theme";
import { saveToDevice, sizeLabel, type SavableFile } from "../utils/files";

export default function FileChip({ file }: { file: ChatFile }) {
  const { baseUrl, token } = useAuth();
  const [loaded, setLoaded] = useState<SavableFile | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  async function save() {
    if (!token || busy) return;
    setNote("");
    try {
      let data = loaded;
      if (!data) {
        setBusy(true);
        data = await api.getFile(baseUrl, token, file.id);
        setLoaded(data);
      }
      if (!(await saveToDevice(data))) setNote("Tap again to save");
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Couldn't save that file");
    } finally {
      setBusy(false);
    }
  }

  return (
    <TouchableOpacity style={styles.chip} onPress={save}>
      {busy ? <ActivityIndicator size="small" color="#555" /> : <Ionicons name="download-outline" size={18} color="#2471a3" />}
      <View style={styles.text}>
        <Text style={styles.name} numberOfLines={1}>
          {file.name}
        </Text>
        <Text style={styles.detail}>{note || sizeLabel(file.size)}</Text>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    maxWidth: "100%",
    gap: 8,
    borderWidth: 1,
    borderColor: "#ddd",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 8,
  },
  text: { flexShrink: 1 },
  name: { fontFamily: fonts.medium, fontSize: 14, color: "#222" },
  detail: { fontFamily: fonts.regular, fontSize: 11, color: "#888" },
});
