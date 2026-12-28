// Calculator, unit and money conversion, and date arithmetic.
import React, { useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { api } from "../../api";
import { useAuth } from "../../AuthContext";
import { fonts } from "../../theme";
import { calculate, showNumber } from "../../utils/calc";
import { convertUnit, UNITS, type UnitKind } from "../../utils/units";
import { addDays, daysBetween, fromDay, today } from "../../utils/when";
import { Card, Chips, kit } from "../kit";
import { Button, Field, ui } from "../ui";

const KEYS = [["C", "(", ")", "÷"], ["7", "8", "9", "×"], ["4", "5", "6", "−"], ["1", "2", "3", "+"], ["0", ".", "%", "="]];

export function Calculator() {
  const [sum, setSum] = useState("");
  const [past, setPast] = useState<string[]>([]);
  const value = calculate(sum);

  function press(key: string) {
    if (key === "C") return setSum("");
    if (key === "=") {
      if (value === null) return;
      setPast((p) => [`${sum} = ${showNumber(value)}`, ...p].slice(0, 6));
      return setSum(showNumber(value));
    }
    setSum((s) => s + key);
  }

  return (
    <View style={{ gap: 8 }}>
      <Field value={sum} onChangeText={setSum} placeholder="Type or tap a sum" onSubmitEditing={() => press("=")} style={styles.display} accessibilityLabel="Sum" />
      <Text style={styles.answer}>{value === null ? " " : `= ${showNumber(value)}`}</Text>
      {KEYS.map((row, i) => (
        <View key={i} style={styles.keyRow}>
          {row.map((key) => (
            <TouchableOpacity key={key} style={[styles.key, key === "=" && styles.equals]} onPress={() => press(key)} accessibilityRole="button" accessibilityLabel={key}>
              <Text style={[styles.keyText, key === "=" && { color: "#fff" }]}>{key}</Text>
            </TouchableOpacity>
          ))}
        </View>
      ))}
      <TouchableOpacity onPress={() => setSum((s) => s.slice(0, -1))} style={{ alignSelf: "flex-end" }} hitSlop={8}>
        <Text style={ui.link}>Delete last</Text>
      </TouchableOpacity>
      {past.map((line, i) => (
        <Text key={i} style={ui.muted}>
          {line}
        </Text>
      ))}
    </View>
  );
}

const KINDS = Object.keys(UNITS) as UnitKind[];
const DEFAULTS: Record<UnitKind, [string, string]> = { Length: ["mi", "km"], Weight: ["lb", "kg"], Temperature: ["°F", "°C"], Volume: ["gal", "L"], Area: ["acre", "sq ft"], Speed: ["mph", "km/h"] };
const CURRENCIES = ["USD", "EUR", "GBP", "CAD", "MXN", "JPY", "CNY", "INR", "BRL", "AUD", "CHF", "KRW", "PHP"] as const;

function Money() {
  const { baseUrl, token } = useAuth();
  const [amount, setAmount] = useState("100");
  const [from, setFrom] = useState<(typeof CURRENCIES)[number]>("USD");
  const [to, setTo] = useState<(typeof CURRENCIES)[number]>("EUR");
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function convert() {
    const value = Number(amount.replace(/[$,\s]/g, ""));
    if (!(value > 0) || !token) return setError("Enter an amount.");
    setBusy(true);
    setError("");
    setAnswer("");
    try {
      const r = from === to ? { result: value, date: today() } : await api.convertMoney(baseUrl, token, value, from, to);
      setAnswer(`${value.toLocaleString()} ${from} = ${r.result.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${to} (rate of ${r.date})`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t get the rate");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Money">
      <Field value={amount} onChangeText={setAmount} keyboardType="decimal-pad" accessibilityLabel="Amount of money" />
      <Text style={styles.label}>From</Text>
      <Chips options={CURRENCIES} value={from} onPick={setFrom} />
      <Text style={styles.label}>To</Text>
      <Chips options={CURRENCIES} value={to} onPick={setTo} />
      <Button label={busy ? "Checking…" : "Convert money"} onPress={convert} disabled={busy} />
      {answer ? <Text style={[kit.strong, { marginTop: 8 }]}>{answer}</Text> : null}
      {error ? <Text style={ui.error}>{error}</Text> : null}
    </Card>
  );
}

export function UnitTool() {
  const [kind, setKind] = useState<UnitKind>("Length");
  const [from, setFrom] = useState("mi");
  const [to, setTo] = useState("km");
  const [amount, setAmount] = useState("1");
  const value = calculate(amount);
  const units = Object.keys(UNITS[kind]);

  return (
    <View>
      <Chips
        options={KINDS}
        value={kind}
        onPick={(k) => {
          setKind(k);
          setFrom(DEFAULTS[k][0]);
          setTo(DEFAULTS[k][1]);
        }}
      />
      <Card>
        <Field value={amount} onChangeText={setAmount} keyboardType="numbers-and-punctuation" accessibilityLabel="Amount" />
        <Text style={styles.label}>From</Text>
        <Chips options={units} value={from} onPick={setFrom} />
        <Text style={styles.label}>To</Text>
        <Chips options={units} value={to} onPick={setTo} />
        <Text style={styles.answer}>
          {value === null ? "Enter a number" : `${showNumber(value)} ${from} = ${showNumber(Number(convertUnit(kind, value, from, to).toPrecision(8)))} ${to}`}
        </Text>
      </Card>
      <Money />
    </View>
  );
}

const isDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(fromDay(d).getTime());
const longDay = (d: string) => fromDay(d).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" });

export function age(born: string, on: string): number {
  return Number(on.slice(0, 4)) - Number(born.slice(0, 4)) - (on.slice(5) < born.slice(5) ? 1 : 0);
}

export function DateTool() {
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState("");
  const [start, setStart] = useState(today());
  const [days, setDays] = useState("");
  const [born, setBorn] = useState("");
  const gap = isDay(from) && isDay(to) ? daysBetween(from, to) : null;
  const moved = isDay(start) && /^-?\d{1,5}$/.test(days.trim()) ? addDays(start, Number(days)) : null;

  return (
    <View>
      <Text style={[ui.muted, { marginBottom: 8 }]}>Write dates like 2026-03-05.</Text>
      <Card title="Days between">
        <View style={kit.addRow}>
          <Field value={from} onChangeText={setFrom} style={kit.grow} accessibilityLabel="First date" />
          <Field value={to} onChangeText={setTo} placeholder="2027-01-01" style={kit.grow} accessibilityLabel="Second date" />
        </View>
        {gap !== null ? (
          <Text style={kit.strong}>
            {Math.abs(gap)} day{Math.abs(gap) === 1 ? "" : "s"}
            {Math.abs(gap) >= 14 ? ` (${(Math.abs(gap) / 7).toFixed(1)} weeks)` : ""}
          </Text>
        ) : null}
      </Card>
      <Card title="Count forward or back">
        <View style={kit.addRow}>
          <Field value={start} onChangeText={setStart} style={kit.grow} accessibilityLabel="Start date" />
          <Field value={days} onChangeText={setDays} placeholder="Days, like 90 or -30" style={kit.grow} accessibilityLabel="Number of days" />
        </View>
        {moved ? <Text style={kit.strong}>{longDay(moved)}</Text> : null}
      </Card>
      <Card title="Age">
        <Field value={born} onChangeText={setBorn} placeholder="Date of birth" accessibilityLabel="Date of birth" />
        {isDay(born) && born <= today() ? (
          <Text style={[kit.strong, { marginTop: 8 }]}>
            {age(born, today())} years old · born on a {fromDay(born).toLocaleDateString(undefined, { weekday: "long" })}
          </Text>
        ) : null}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  display: { fontSize: 24, textAlign: "right" },
  answer: { fontFamily: fonts.semiBold, fontSize: 20, color: "#000", textAlign: "right", minHeight: 28 },
  keyRow: { flexDirection: "row", gap: 8 },
  key: { flex: 1, height: 52, borderRadius: 10, backgroundColor: "#f2f2f2", alignItems: "center", justifyContent: "center" },
  equals: { backgroundColor: "#000" },
  keyText: { fontFamily: fonts.medium, fontSize: 20, color: "#000" },
  label: { fontFamily: fonts.medium, fontSize: 12, color: "#888", marginTop: 8, marginBottom: 6 },
});
