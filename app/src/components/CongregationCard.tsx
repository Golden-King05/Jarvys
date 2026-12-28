// From Index Romano, on the Today page: your parts, your talks and the public
// talk. No AI is involved. Shows nothing until Index Romano is connected.
import React, { useEffect, useState } from "react";
import { Linking, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { api, type CongregationSummary } from "../api";
import { useAuth } from "../AuthContext";
import { fonts } from "../theme";
import { today, whenLabel } from "../utils/when";
import { Card, kit, Loading, Problem } from "./kit";
import { ui } from "./ui";

interface State {
  summary: CongregationSummary | null;
  connected: boolean;
  problem: string;
}

// Kept while the app is open, so switching screens doesn't start over.
let cached: { token: string; day: string; at: number; state: State } | null = null;
export const forgetCongregation = () => (cached = null);

const talk = (t: { outline: string; title: string }) => `${t.outline ? `#${t.outline} ` : ""}${t.title}`.trim();

export default function CongregationCard() {
  const { baseUrl, token } = useAuth();
  const fresh = cached && cached.token === token && cached.day === today() && Date.now() - cached.at < 5 * 60_000 ? cached.state : null;
  const [state, setState] = useState<State | null>(fresh);

  useEffect(() => {
    if (!token || fresh) return;
    let current = true;
    void (async () => {
      let next: State = { summary: null, connected: false, problem: "" };
      try {
        next.connected = (await api.romanoStatus(baseUrl, token)).connected;
        if (next.connected) {
          if (current) setState(next);
          next = { ...next, summary: await api.romanoSummary(baseUrl, token) };
        }
      } catch (e) {
        next = { ...next, problem: e instanceof Error ? e.message : "Couldn’t reach Index Romano" };
      }
      if (!next.problem) cached = { token, day: today(), at: Date.now(), state: next };
      if (current) setState(next);
    })();
    return () => {
      current = false;
    };
    // Once per visit; the cache decides whether to ask again.
  }, [baseUrl, token]);

  if (!state?.connected) return null;
  const s = state.summary;
  const next = s?.myTalks[0];
  const sunday = s?.talks[0];

  return (
    <Card title="Congregation" action="Index Romano" onAction={() => void Linking.openURL("https://index-romano.web.app")}>
      <Problem text={state.problem} />
      {!s && !state.problem ? <Loading /> : null}
      {next ? (
        <View style={styles.mine}>
          <Text style={styles.mineLabel}>Your next talk · {whenLabel(next.date)}</Text>
          <Text style={kit.text}>
            {talk(next)}
            {next.hall ? ` · at ${next.hall}` : ""}
          </Text>
        </View>
      ) : null}
      {s?.meetings.map((m) => (
        <View key={`${m.date}-${m.kind}`} style={[styles.line, kit.line]}>
          <Text style={kit.strong}>
            {whenLabel(m.date)} · {m.kind === "midweek" ? "Midweek meeting" : "Weekend meeting"}
          </Text>
          {m.parts.length ? <Text style={styles.part}>Your part: {m.parts.join(", ")}</Text> : null}
          {m.study ? <Text style={ui.muted}>Watchtower: {m.study}</Text> : null}
        </View>
      ))}
      {sunday ? (
        <View style={[styles.line, kit.line]}>
          <Text style={ui.muted}>Public talk · {whenLabel(sunday.date)}</Text>
          {sunday.occasion ? <Text style={kit.text}>{sunday.occasion}</Text> : null}
          {sunday.speaker ? (
            <Text style={kit.text}>
              {sunday.speaker}: {talk(sunday)}
            </Text>
          ) : null}
        </View>
      ) : null}
      {s && !s.meetings.length && !sunday && !next ? <Text style={ui.muted}>Nothing on the schedule yet.</Text> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  mine: { backgroundColor: "#eef6fb", borderRadius: 10, padding: 10, marginBottom: 6 },
  mineLabel: { fontFamily: fonts.semiBold, fontSize: 13, color: "#1f618d", marginBottom: 2 },
  line: { paddingVertical: 8 },
  part: { fontFamily: fonts.semiBold, fontSize: 14, color: "#1f618d" },
});
