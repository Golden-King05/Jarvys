// Habits and spending.
import React, { useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { api } from "../api";
import { useAuth } from "../AuthContext";
import ConfirmAction from "../components/ConfirmAction";
import { Bar, Card, Chip, Chips, Empty, kit, Loading, Problem, Screen } from "../components/kit";
import { Button, Field, ui } from "../components/ui";
import { fonts } from "../theme";
import { useItems, type Expense, type Habit } from "../utils/useLife";
import { addDays, fromDay, today, whenLabel } from "../utils/when";

const CATEGORIES = ["Auto", "Gas", "Groceries", "Eating out", "Bills", "Car", "Health", "Shopping", "Other"] as const;

// Days in a row, counting back from today (or yesterday, if today isn't ticked yet).
export function streak(days: string[], now: string): number {
  const has = new Set(days);
  let day = has.has(now) ? now : addDays(now, -1);
  let n = 0;
  while (has.has(day)) {
    n++;
    day = addDays(day, -1);
  }
  return n;
}

function Habits() {
  const habits = useItems<Habit>("habit");
  const [name, setName] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const day = today();
  const week = Array.from({ length: 7 }, (_, i) => addDays(day, i - 6));

  async function add() {
    if (name.trim() && (await habits.add({ name: name.trim() }))) setName("");
  }

  return (
    <>
      <View style={kit.addRow}>
        <Field value={name} onChangeText={setName} placeholder="New habit, like Exercise" maxLength={60} style={kit.grow} onSubmitEditing={add} />
        <Button label="Add" onPress={add} disabled={!name.trim()} />
      </View>
      <Problem text={habits.error} />
      {habits.loading ? <Loading /> : null}
      {!habits.loading && !habits.items.length ? <Empty>No habits yet.</Empty> : null}
      {habits.items.map((h) => {
        const run = streak(h.days, day);
        return (
          <Card key={h.id}>
            <TouchableOpacity style={styles.head} onPress={() => setOpen(open === h.id ? null : h.id)}>
              <Text style={[kit.strong, kit.grow]}>{h.name}</Text>
              <Text style={ui.muted}>{run ? `🔥 ${run} day${run === 1 ? "" : "s"}` : `${h.days.length} total`}</Text>
            </TouchableOpacity>
            <View style={styles.week}>
              {week.map((d) => {
                const on = h.days.includes(d);
                return (
                  <TouchableOpacity
                    key={d}
                    style={styles.day}
                    onPress={() => void habits.update(h.id, { days: on ? h.days.filter((x) => x !== d) : [...h.days, d] })}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    accessibilityLabel={`${h.name}, ${whenLabel(d)}`}
                  >
                    <Text style={[ui.muted, d === day && styles.todayLabel]}>{fromDay(d).toLocaleDateString(undefined, { weekday: "narrow" })}</Text>
                    <View style={[styles.dot, on && styles.dotOn]}>{on ? <Ionicons name="checkmark" size={18} color="#fff" /> : null}</View>
                  </TouchableOpacity>
                );
              })}
            </View>
            {open === h.id ? (
              <ConfirmAction label="Delete habit" warning={`Delete “${h.name}” and its history?`} action="Delete" onConfirm={() => habits.remove(h.id)} />
            ) : null}
          </Card>
        );
      })}
    </>
  );
}

function Spending() {
  const { baseUrl, token } = useAuth();
  const expenses = useItems<Expense>("expense");
  const budget = useItems<{ id: string; monthly: number }>("budget");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("Auto");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const [month, setMonth] = useState(today().slice(0, 7));
  const [limit, setLimit] = useState<string | null>(null);

  const inMonth = expenses.items.filter((e) => e.day.startsWith(month)).sort((a, b) => b.day.localeCompare(a.day) || b.createdAt.localeCompare(a.createdAt));
  const total = inMonth.reduce((n, e) => n + e.amount, 0);
  const byCategory = Object.entries(inMonth.reduce<Record<string, number>>((all, e) => ({ ...all, [e.category]: (all[e.category] ?? 0) + e.amount }), {})).sort((a, b) => b[1] - a[1]);
  const monthly = budget.items[0]?.monthly ?? 0;
  const monthName = fromDay(`${month}-01`).toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const shift = (n: number) => {
    const d = fromDay(`${month}-15`);
    d.setMonth(d.getMonth() + n);
    setMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };

  async function add() {
    const value = Math.round(Number(amount.replace(/[$,\s]/g, "")) * 100) / 100;
    if (!(value > 0)) return setProblem("Enter an amount, like 12.50.");
    setProblem("");
    setBusy(true);
    const ok = await expenses.add({ amount: value, note: note.trim(), day: today(), ...(category === "Auto" ? {} : { category }) });
    setBusy(false);
    if (ok) {
      setAmount("");
      setNote("");
      setCategory("Auto");
      setMonth(today().slice(0, 7));
    }
  }

  async function saveBudget() {
    const value = Number((limit ?? "").replace(/[$,\s]/g, "") || 0);
    if (!(value >= 0)) return setProblem("Enter the budget as a number.");
    setProblem("");
    await budget.run(async () => {
      await api.setBudget(baseUrl, token!, value);
      await budget.reload();
    });
    setLimit(null);
  }

  return (
    <>
      <Card title="Log a purchase">
        <View style={kit.addRow}>
          <Field value={amount} onChangeText={setAmount} placeholder="$0.00" keyboardType="decimal-pad" style={{ width: 100 }} />
          <Field value={note} onChangeText={setNote} placeholder="What for" maxLength={200} style={kit.grow} onSubmitEditing={add} />
        </View>
        <View style={[kit.chips, { marginTop: 6 }]}>
          {CATEGORIES.map((c) => (
            <Chip key={c} label={c} on={c === category} onPress={() => setCategory(c)} />
          ))}
        </View>
        <Button label={busy ? "Adding…" : "Add"} onPress={add} disabled={busy || !amount.trim()} />
      </Card>
      <Problem text={problem || expenses.error || budget.error} />

      <Card>
        <View style={styles.head}>
          <TouchableOpacity onPress={() => shift(-1)} hitSlop={10} accessibilityLabel="Month before">
            <Ionicons name="chevron-back" size={20} color="#000" />
          </TouchableOpacity>
          <Text style={[kit.strong, kit.grow, { textAlign: "center" }]}>{monthName}</Text>
          <TouchableOpacity onPress={() => shift(1)} hitSlop={10} accessibilityLabel="Month after">
            <Ionicons name="chevron-forward" size={20} color="#000" />
          </TouchableOpacity>
        </View>
        <Text style={styles.total}>${total.toFixed(2)}</Text>
        {monthly ? (
          <>
            <Bar part={total / monthly} color={total > monthly ? "#c0392b" : "#27ae60"} />
            <Text style={[ui.muted, { textAlign: "center", marginTop: 6 }]}>
              {total > monthly ? `$${(total - monthly).toFixed(2)} over` : `$${(monthly - total).toFixed(2)} left of`} ${monthly.toFixed(0)}
            </Text>
          </>
        ) : null}
        {limit === null ? (
          <TouchableOpacity onPress={() => setLimit(monthly ? String(monthly) : "")} style={{ alignSelf: "center", paddingVertical: 8 }}>
            <Text style={ui.link}>{monthly ? "Change monthly budget" : "Set a monthly budget"}</Text>
          </TouchableOpacity>
        ) : (
          <View style={[kit.addRow, { marginTop: 8 }]}>
            <Field value={limit} onChangeText={setLimit} placeholder="Monthly budget (0 for none)" keyboardType="decimal-pad" style={kit.grow} onSubmitEditing={saveBudget} />
            <Button label="Save" onPress={saveBudget} />
          </View>
        )}
        {byCategory.map(([name, sum]) => (
          <View key={name} style={{ marginTop: 10 }}>
            <View style={styles.head}>
              <Text style={[kit.text, kit.grow]}>{name}</Text>
              <Text style={ui.muted}>${sum.toFixed(2)}</Text>
            </View>
            <Bar part={sum / total} />
          </View>
        ))}
      </Card>

      {expenses.loading ? <Loading /> : null}
      {inMonth.length ? (
        <Card title="Purchases">
          {inMonth.map((e) => (
            <View key={e.id} style={[kit.row, kit.line]}>
              <View style={kit.grow}>
                <Text style={kit.text}>{e.note || e.category}</Text>
                <Text style={ui.muted}>
                  {whenLabel(e.day)} · {e.category}
                </Text>
              </View>
              <Text style={kit.strong}>${e.amount.toFixed(2)}</Text>
              <TouchableOpacity onPress={() => void expenses.remove(e.id)} hitSlop={10} accessibilityLabel={`Remove ${e.note || e.category}`}>
                <Ionicons name="close" size={18} color="#999" />
              </TouchableOpacity>
            </View>
          ))}
        </Card>
      ) : (
        <Empty>Nothing logged this month. In chat you can say “I spent $20 on gas”.</Empty>
      )}
    </>
  );
}

export default function TrackersScreen() {
  const [tab, setTab] = useState<"habits" | "spending">("habits");
  return (
    <Screen title="Trackers">
      <Chips options={["habits", "spending"] as const} value={tab} onPick={setTab} labels={{ habits: "Habits", spending: "Spending" }} />
      {tab === "habits" ? <Habits /> : <Spending />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", gap: 8 },
  week: { flexDirection: "row", justifyContent: "space-between", marginTop: 10 },
  day: { alignItems: "center", gap: 4, flex: 1 },
  todayLabel: { fontFamily: fonts.bold, color: "#000" },
  dot: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, borderColor: "#ddd", alignItems: "center", justifyContent: "center" },
  dotOn: { backgroundColor: "#27ae60", borderColor: "#27ae60" },
  total: { fontFamily: fonts.bold, fontSize: 28, textAlign: "center", marginVertical: 8 },
});
