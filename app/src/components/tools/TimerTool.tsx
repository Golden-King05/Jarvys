// A countdown and a stopwatch.
import React, { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { fonts } from "../../theme";
import { clockText, timer, useTimer } from "../../utils/timer";
import { Card, Chip, Chips, kit } from "../kit";
import { Button, Field, ui } from "../ui";

const PRESETS = [1, 3, 5, 10, 15, 30, 60];

export default function TimerTool() {
  const state = useTimer();
  const [tab, setTab] = useState<"timer" | "stopwatch">("timer");
  const [minutes, setMinutes] = useState("");
  const [label, setLabel] = useState("");

  function start(min: number) {
    if (min > 0 && min <= 24 * 60) timer.start(min * 60_000, label.trim());
  }

  return (
    <View>
      <Chips options={["timer", "stopwatch"] as const} value={tab} onPick={setTab} labels={{ timer: "Timer", stopwatch: "Stopwatch" }} />
      {tab === "timer" ? (
        <Card>
          {state.left !== null ? (
            <>
              <Text style={styles.clock}>{clockText(state.left)}</Text>
              {state.label ? <Text style={styles.center}>{state.label}</Text> : null}
              <View style={styles.buttons}>
                {state.running ? <Button label="Pause" onPress={timer.pause} /> : <Button label="Resume" onPress={timer.resume} />}
                <Button quiet label="Cancel" onPress={timer.clear} />
              </View>
            </>
          ) : (
            <>
              {state.rang ? <Text style={styles.done}>⏰ Time’s up{state.label ? `: ${state.label}` : ""}</Text> : null}
              <Field value={label} onChangeText={setLabel} placeholder="What’s it for? (optional)" maxLength={60} />
              <View style={[kit.chips, { marginTop: 10 }]}>
                {PRESETS.map((m) => (
                  <Chip key={m} label={`${m} min`} onPress={() => start(m)} />
                ))}
              </View>
              <View style={kit.addRow}>
                <Field value={minutes} onChangeText={setMinutes} placeholder="Other minutes" keyboardType="decimal-pad" style={kit.grow} onSubmitEditing={() => start(Number(minutes))} />
                <Button label="Start" onPress={() => start(Number(minutes))} disabled={!(Number(minutes) > 0)} />
              </View>
              <Text style={ui.muted}>The alarm sounds while Jarvys is open on the screen.</Text>
            </>
          )}
        </Card>
      ) : (
        <Card>
          <Text style={styles.clock}>{clockText(state.watched, true)}</Text>
          <View style={styles.buttons}>
            <Button label={state.watching ? "Stop" : "Start"} onPress={timer.watchToggle} />
            {state.watching ? <Button quiet label="Lap" onPress={timer.watchLap} /> : <Button quiet label="Reset" onPress={timer.watchReset} />}
          </View>
          {state.laps.map((lap, i) => (
            <View key={i} style={[kit.row, kit.line]}>
              <Text style={[ui.muted, kit.grow]}>Lap {state.laps.length - i}</Text>
              <Text style={kit.text}>{clockText(lap - (state.laps[i + 1] ?? 0), true)}</Text>
              <Text style={ui.muted}>{clockText(lap, true)}</Text>
            </View>
          ))}
        </Card>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  clock: { fontFamily: fonts.bold, fontSize: 56, textAlign: "center", fontVariant: ["tabular-nums"] },
  center: { fontFamily: fonts.regular, textAlign: "center", color: "#555" },
  done: { fontFamily: fonts.semiBold, fontSize: 18, textAlign: "center", marginBottom: 12 },
  buttons: { flexDirection: "row", justifyContent: "center", gap: 10, marginVertical: 8 },
});
