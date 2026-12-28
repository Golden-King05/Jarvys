// Birthdays, anniversaries and other days to look forward to.
import React, { useState } from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { api } from "../api";
import { useAuth } from "../AuthContext";
import { useItems, type DateItem } from "../utils/useLife";
import { addToCalendar } from "../utils/ics";
import { nextOccurrence } from "../utils/when";
import ConfirmAction from "./ConfirmAction";
import DateRow from "./DateRow";
import { Card, Chips, Empty, kit, Loading, Problem } from "./kit";
import { Button, Field, ui } from "./ui";

export const byNext = (a: DateItem, b: DateItem) => (nextOccurrence(a.day, a.yearly) ?? "9999").localeCompare(nextOccurrence(b.day, b.yearly) ?? "9999");

export default function DatesSection() {
  const { baseUrl, token } = useAuth();
  const dates = useItems<DateItem>("date");
  const [title, setTitle] = useState("");
  const [when, setWhen] = useState("");
  const [repeat, setRepeat] = useState<"yearly" | "once">("yearly");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  async function add() {
    if (!title.trim() || !when.trim() || busy) return;
    setBusy(true);
    const ok = await dates.run(async () => {
      await api.addDate(baseUrl, token!, title.trim(), when.trim(), repeat === "yearly");
      await dates.reload();
    });
    if (ok) {
      setTitle("");
      setWhen("");
    }
    setBusy(false);
  }

  return (
    <>
      <Card title="Add a date">
        <Field value={title} onChangeText={setTitle} placeholder="Sam’s birthday" accessibilityLabel="Name of the date" style={{ marginBottom: 8 }} />
        <Field value={when} onChangeText={setWhen} placeholder="May 3, 1998 (year optional)" accessibilityLabel="The date" onSubmitEditing={add} style={{ marginBottom: 8 }} />
        <Chips options={["yearly", "once"] as const} value={repeat} labels={{ yearly: "Every year", once: "Just once" }} onPick={setRepeat} />
        <Button label={busy ? "Saving…" : "Save date"} onPress={add} disabled={busy || !title.trim() || !when.trim()} />
      </Card>
      <Problem text={dates.error} />
      {dates.loading ? <Loading /> : null}
      {!dates.loading && !dates.items.length ? <Empty>No dates yet. You can also tell chat “Sam’s birthday is May 3”.</Empty> : null}
      {dates.items.length ? (
        <Card title="Coming round">
          {[...dates.items].sort(byNext).map((d) => {
            const next = nextOccurrence(d.day, d.yearly);
            return (
              <View key={d.id}>
                <DateRow item={d}>
                  <TouchableOpacity onPress={() => setOpen(open === d.id ? null : d.id)} hitSlop={10} accessibilityRole="button" accessibilityLabel={`More about ${d.title}`}>
                    <Ionicons name={open === d.id ? "chevron-up" : "ellipsis-horizontal"} size={20} color="#888" />
                  </TouchableOpacity>
                </DateRow>
                {open === d.id ? (
                  <View style={[kit.buttons, { marginTop: 0, marginBottom: 8 }]}>
                    {next ? <Button quiet label="Add to calendar" onPress={() => void addToCalendar(d.id, d.title, next, d.yearly ? "yearly" : "")} /> : null}
                    <ConfirmAction label="Delete" warning={`Delete “${d.title}”?`} action="Delete" onConfirm={() => dates.remove(d.id)} />
                  </View>
                ) : null}
              </View>
            );
          })}
        </Card>
      ) : null}
      <Text style={ui.muted}>Today shows what’s coming in the next month.</Text>
    </>
  );
}
