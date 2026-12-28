// Scriptures to learn by heart. Each time one is remembered it comes back
// after a longer gap; each miss brings it back the next day.
import React, { useState } from "react";
import { Linking, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { api } from "../api";
import { useAuth } from "../AuthContext";
import { fonts } from "../theme";
import { referenceUrl } from "../utils/jw";
import { useItems, type Verse } from "../utils/useLife";
import { addDays, today, whenLabel } from "../utils/when";
import ConfirmAction from "./ConfirmAction";
import { Card, Chips, Empty, kit, Loading, Problem } from "./kit";
import { Button, Field, ui } from "./ui";

const GAPS = [1, 3, 7, 14, 30, 60, 120];
export const isDue = (v: Verse, day = today()) => !v.due || v.due <= day;

// "For God loved" → "F G l", a nudge without giving it away.
const firstLetters = (text: string) => text.replace(/(\p{L})[\p{L}\p{N}’']*/gu, "$1");

type Way = "words" | "reference";

function Practice({ verse, way, onAnswer }: { verse: Verse; way: Way; onAnswer: (knew: boolean) => void }) {
  const [shown, setShown] = useState<"nothing" | "hint" | "all">("nothing");
  // Without the words saved there is only the reference to go on.
  const reverse = way === "reference" && !!verse.text;
  const url = referenceUrl(verse.reference);
  return (
    <View style={styles.practice}>
      {reverse ? <Text style={styles.words}>“{verse.text}”</Text> : <Text style={styles.reference}>{verse.reference}</Text>}
      {shown === "hint" && !reverse ? <Text style={styles.hint}>{firstLetters(verse.text)}</Text> : null}
      {shown === "all" ? (
        <>
          {reverse ? <Text style={styles.reference}>{verse.reference}</Text> : <Text style={styles.words}>{verse.text || "Say it, then check it in your Bible."}</Text>}
          {url ? (
            <TouchableOpacity onPress={() => void Linking.openURL(url)} hitSlop={8} accessibilityRole="link">
              <Text style={ui.link}>Open on wol.jw.org</Text>
            </TouchableOpacity>
          ) : null}
          <Text style={ui.muted}>Did you have it?</Text>
          <View style={styles.buttons}>
            <Button label="Got it" onPress={() => onAnswer(true)} />
            <Button quiet label="Not yet" onPress={() => onAnswer(false)} />
          </View>
        </>
      ) : (
        <View style={styles.buttons}>
          <Button label="Show" onPress={() => setShown("all")} />
          {!reverse && verse.text && shown === "nothing" ? <Button quiet label="First letters" onPress={() => setShown("hint")} /> : null}
        </View>
      )}
    </View>
  );
}

export default function MemoryVerses() {
  const { baseUrl, token } = useAuth();
  const verses = useItems<Verse>("verse");
  const [reference, setReference] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [way, setWay] = useState<Way>("words");
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState("");
  const [turn, setTurn] = useState(0);

  const due = verses.items.filter((v) => isDue(v)).sort((a, b) => (a.due ?? "").localeCompare(b.due ?? ""));
  const current = due[0];

  async function add() {
    if (!reference.trim() || busy) return;
    setBusy(true);
    const ok = await verses.run(async () => {
      await api.addVerse(baseUrl, token!, reference.trim(), text);
      await verses.reload();
    });
    if (ok) {
      setReference("");
      setText("");
    }
    setBusy(false);
  }

  function answer(verse: Verse, knew: boolean) {
    const step = knew ? Math.min(GAPS.length - 1, verse.step + 1) : 0;
    setTurn((n) => n + 1);
    void verses.update(verse.id, { step, due: addDays(today(), knew ? GAPS[verse.step] : 1) });
  }

  return (
    <>
      <Problem text={verses.error} />
      {verses.loading ? <Loading /> : null}
      {verses.items.length ? (
        <Card title={due.length ? `Practice · ${due.length} to go` : "Practice"}>
          {current ? (
            <>
              <Chips options={["words", "reference"] as const} value={way} labels={{ words: "Say the words", reference: "Name the scripture" }} onPick={setWay} />
              <Practice key={`${current.id}-${way}-${turn}`} verse={current} way={way} onAnswer={(knew) => answer(current, knew)} />
            </>
          ) : (
            <Empty>All done for today. Nicely learned.</Empty>
          )}
        </Card>
      ) : null}

      <Card title="Add a scripture">
        <Field value={reference} onChangeText={setReference} placeholder="John 3:16" autoCorrect={false} accessibilityLabel="Scripture" onSubmitEditing={add} style={{ marginBottom: 8 }} />
        <Field value={text} onChangeText={setText} placeholder="The words (filled in for you if Index Romano is connected)" multiline accessibilityLabel="The words" style={{ minHeight: 70, marginBottom: 8 }} />
        <Button label={busy ? "Adding…" : "Add"} onPress={add} disabled={busy || !reference.trim()} />
      </Card>

      {verses.items.length ? (
        <Card title={`Your scriptures · ${verses.items.length}`}>
          {verses.items.map((v) => (
            <View key={v.id} style={kit.line}>
              <TouchableOpacity
                style={kit.row}
                onPress={() => {
                  setOpen(open === v.id ? null : v.id);
                  setEditing(v.text);
                }}
                accessibilityRole="button"
                accessibilityState={{ expanded: open === v.id }}
              >
                <Text style={[kit.text, kit.grow]}>{v.reference}</Text>
                <Text style={ui.muted}>{isDue(v) ? "due" : whenLabel(v.due!)}</Text>
                <Ionicons name={open === v.id ? "chevron-up" : "chevron-down"} size={16} color="#999" />
              </TouchableOpacity>
              {open === v.id ? (
                <View style={{ paddingBottom: 10, gap: 8 }}>
                  <Field value={editing} onChangeText={setEditing} multiline placeholder="Type the words to practice them" accessibilityLabel={`Words of ${v.reference}`} style={{ minHeight: 70 }} />
                  {editing !== v.text ? <Button label="Save words" onPress={() => void verses.update(v.id, { text: editing })} /> : null}
                  <ConfirmAction label="Remove" warning={`Remove ${v.reference} from your memory verses?`} action="Remove" onConfirm={() => verses.remove(v.id)} />
                </View>
              ) : null}
            </View>
          ))}
        </Card>
      ) : !verses.loading ? (
        <Empty>No scriptures yet. Add one above, or tell chat “memorize John 3:16”.</Empty>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  practice: { gap: 10, alignItems: "center", paddingVertical: 6 },
  reference: { fontFamily: fonts.bold, fontSize: 22, color: "#000", textAlign: "center" },
  words: { fontFamily: fonts.regular, fontSize: 17, lineHeight: 26, color: "#111", textAlign: "center" },
  hint: { fontFamily: fonts.medium, fontSize: 17, lineHeight: 28, color: "#888", textAlign: "center", letterSpacing: 1 },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: 10, justifyContent: "center" },
});
