// Settings for Index Romano: connect it, and choose what chat's AI may read.
import React, { useCallback, useEffect, useState } from "react";
import { Platform, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { api, type RomanoStatus } from "../api";
import { useAuth } from "../AuthContext";
import { takeReturn } from "../utils/romanoReturn";
import { forgetCongregation } from "./CongregationCard";
import ConfirmAction from "./ConfirmAction";
import { Card, kit } from "./kit";
import { Button, ui } from "./ui";

const CHOICES = [
  { key: "bible", label: "Bible verses", detail: "Verses and the Hebrew or Greek words." },
  { key: "study", label: "My notes, highlights and talk outlines", detail: "What it reads goes to whichever AI answers." },
  { key: "congregation", label: "Congregation schedules", detail: "Includes other people’s names. Google’s free AI may use what it is sent to improve its products." },
] as const;

export default function RomanoSettings() {
  const { baseUrl, token } = useAuth();
  const [status, setStatus] = useState<RomanoStatus | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const attempt = useCallback(async (work: () => Promise<unknown>) => {
    setError("");
    setNote("");
    setBusy(true);
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn’t work");
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!token) return;
    const back = takeReturn();
    void attempt(async () => {
      if (back?.ticket) {
        setStatus(await api.romanoFinish(baseUrl, token, back.ticket));
        forgetCongregation();
        setNote("Index Romano is connected.");
      } else {
        setStatus(await api.romanoStatus(baseUrl, token));
        if (back?.error) setError(back.error);
      }
    }).finally(async () => {
      // Even if finishing failed, show how things stand.
      if (back?.ticket) setStatus(await api.romanoStatus(baseUrl, token).catch(() => null));
    });
  }, [baseUrl, token, attempt]);

  if (!status) return error ? <Text style={ui.error}>{error}</Text> : null;

  return (
    <Card title="Index Romano">
      <Text style={ui.muted}>
        Your Bible study and congregation app. Connected, Today shows your meeting parts and the public talk, and chat can quote verses from it. Jarvys can only read from it, never change anything.
      </Text>
      {status.connected ? (
        <>
          <View style={kit.row}>
            <View style={styles.dot} />
            <Text style={kit.strong}>Connected</Text>
          </View>
          <Text style={[kit.text, { marginTop: 4 }]}>What may chat’s AI read?</Text>
          {CHOICES.map((c) => (
            <TouchableOpacity
              key={c.key}
              style={[kit.row, { alignItems: "flex-start" }]}
              disabled={busy}
              onPress={() => attempt(async () => setStatus(await api.romanoSettings(baseUrl, token!, { [c.key]: !status[c.key] })))}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: status[c.key] }}
              accessibilityLabel={c.label}
            >
              <Ionicons name={status[c.key] ? "checkbox" : "square-outline"} size={22} color="#000" />
              <View style={kit.grow}>
                <Text style={kit.text}>{c.label}</Text>
                <Text style={ui.muted}>{c.detail}</Text>
              </View>
            </TouchableOpacity>
          ))}
          <Text style={[ui.muted, { marginBottom: 6 }]}>Today’s card, and asking “my assignments”, “public talk this week” or “John 17:3”, don’t use any AI.</Text>
          <ConfirmAction
            label="Disconnect Index Romano"
            warning="Stop Jarvys reading from Index Romano? Nothing in Index Romano changes."
            action="Disconnect"
            onConfirm={() =>
              attempt(async () => {
                await api.romanoRemove(baseUrl, token!);
                forgetCongregation();
                setStatus({ ...status, connected: false });
              })
            }
          />
        </>
      ) : (
        <View style={{ gap: 8, marginTop: 8 }}>
          <Button
            label={busy ? "Opening…" : "Connect Index Romano"}
            disabled={busy}
            onPress={() =>
              attempt(async () => {
                if (Platform.OS !== "web") return setNote("Connect it from the web version of Jarvys.");
                window.location.assign((await api.romanoConnect(baseUrl, token!)).url);
              })
            }
          />
          <Text style={ui.muted}>You’ll sign in on Index Romano and tap Allow. It will mention that Jarvys isn’t Claude; that’s expected.</Text>
        </View>
      )}
      {note ? <Text style={[kit.text, { marginTop: 8 }]}>{note}</Text> : null}
      {error ? <Text style={[ui.error, { marginTop: 8 }]}>{error}</Text> : null}
    </Card>
  );
}

const styles = StyleSheet.create({ dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: "#27ae60" } });
