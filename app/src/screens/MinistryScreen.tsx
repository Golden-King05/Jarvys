// A private record of the ministry: whether you shared this month, Bible
// studies, pioneer hours, and who to call on again. None of it goes to any AI.
import React, { useState } from "react";
import { Platform, Share, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { api } from "../api";
import { useAuth } from "../AuthContext";
import ConfirmAction from "../components/ConfirmAction";
import { Bar, Card, Chips, Empty, kit, Loading, Problem, Screen } from "../components/kit";
import { Button, Field, ui } from "../components/ui";
import { fonts } from "../theme";
import { useItems, type MinistryMonth, type Visit } from "../utils/useLife";
import { addDays, fromDay, today, whenLabel } from "../utils/when";

const GOALS = ["0", "15", "30", "50"] as const;
const QUICK = [15, 30, 60, 120];

const monthName = (month: string) => fromDay(`${month}-01`).toLocaleDateString(undefined, { month: "long", year: "numeric" });
const shiftMonth = (month: string, by: number) => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + by, 1, 12);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const minutesIn = (m?: MinistryMonth) => (m?.log ?? []).reduce((n, e) => n + e.minutes, 0);
const clock = (minutes: number) => `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ""}`;
const short = (minutes: number) => (minutes < 60 ? `+${minutes} min` : `+${minutes / 60} h`);
// The service year runs September to August.
const serviceStart = (month: string) => `${Number(month.slice(0, 4)) - (month.slice(5) < "09" ? 1 : 0)}-09`;

function Month() {
  const { baseUrl, token } = useAuth();
  const months = useItems<MinistryMonth>("ministry");
  const goals = useItems<{ id: string; hours: number }>("ministryGoal");
  const [month, setMonth] = useState(today().slice(0, 7));
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const current = months.items.find((m) => m.month === month);
  const goal = goals.items[0]?.hours ?? 0;
  const minutes = minutesIn(current);
  const studies = current?.studies ?? 0;
  const yearFrom = serviceStart(month);
  const yearMinutes = months.items.filter((m) => m.month >= yearFrom && m.month <= month).reduce((n, m) => n + minutesIn(m), 0);
  const counting = goal > 0 || minutes > 0;
  const thisMonth = month === today().slice(0, 7);
  // A past month's time goes on its last day, so it lands in the right month.
  const logDay = thisMonth ? today() : addDays(`${shiftMonth(month, 1)}-01`, -1);

  async function change(data: Omit<Parameters<typeof api.ministry>[2], "month">) {
    if (busy) return;
    setBusy(true);
    await months.run(async () => {
      await api.ministry(baseUrl, token!, { month, ...data });
      await months.reload();
    });
    setBusy(false);
  }

  function setGoal(hours: number) {
    const saved = goals.items[0];
    void (saved ? goals.update(saved.id, { hours }) : goals.add({ hours }));
  }

  function addCustom() {
    const n = Math.round(Number(custom.replace(",", ".")) * 60);
    if (!(n >= 1 && n <= 1440)) return;
    setCustom("");
    void change({ add: { day: logDay, minutes: n } });
  }

  const report = [
    `Field service report, ${monthName(month)}`,
    `Shared in the ministry: ${current?.shared ? "Yes" : "No"}`,
    `Bible studies: ${studies}`,
    ...(goal > 0 ? [`Hours: ${Math.floor(minutes / 60)}`] : []),
  ].join("\n");

  async function send() {
    if (Platform.OS !== "web") return void Share.share({ message: report });
    try {
      await navigator.clipboard.writeText(report);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // The browser refused; the text is on screen to select by hand.
    }
  }

  if (months.loading || goals.loading) return <Loading />;

  return (
    <>
      <View style={styles.monthRow}>
        <TouchableOpacity onPress={() => setMonth(shiftMonth(month, -1))} hitSlop={12} accessibilityRole="button" accessibilityLabel="Month before">
          <Ionicons name="chevron-back" size={22} color="#000" />
        </TouchableOpacity>
        <Text style={styles.month}>{monthName(month)}</Text>
        <TouchableOpacity onPress={() => setMonth(shiftMonth(month, 1))} disabled={thisMonth} hitSlop={12} accessibilityRole="button" accessibilityLabel="Month after">
          <Ionicons name="chevron-forward" size={22} color={thisMonth ? "#ddd" : "#000"} />
        </TouchableOpacity>
      </View>
      <Problem text={months.error || goals.error} />

      <Card>
        <TouchableOpacity style={kit.row} onPress={() => void change({ shared: !current?.shared })} accessibilityRole="checkbox" accessibilityState={{ checked: !!current?.shared }} accessibilityLabel="I shared in the ministry">
          <Ionicons name={current?.shared ? "checkbox" : "square-outline"} size={26} color={current?.shared ? "#27ae60" : "#000"} />
          <Text style={[kit.strong, kit.grow]}>I shared in the ministry</Text>
        </TouchableOpacity>
        <View style={[kit.row, kit.line]}>
          <Text style={[kit.text, kit.grow]}>Bible studies</Text>
          <TouchableOpacity style={styles.step} onPress={() => void change({ studies: Math.max(0, studies - 1) })} disabled={!studies} accessibilityRole="button" accessibilityLabel="One study fewer">
            <Ionicons name="remove" size={20} color={studies ? "#000" : "#ccc"} />
          </TouchableOpacity>
          <Text style={styles.count} accessibilityLabel={`${studies} Bible studies`}>
            {studies}
          </Text>
          <TouchableOpacity style={styles.step} onPress={() => void change({ studies: studies + 1 })} accessibilityRole="button" accessibilityLabel="One study more">
            <Ionicons name="add" size={20} color="#000" />
          </TouchableOpacity>
        </View>
      </Card>

      {counting ? (
        <Card title="Hours">
          <Text style={styles.hours}>
            {clock(minutes)}
            {goal ? <Text style={kit.text}> of {goal} h</Text> : null}
          </Text>
          {goal ? <Bar part={minutes / (goal * 60)} color={minutes >= goal * 60 ? "#27ae60" : "#000"} style={{ marginTop: 6 }} /> : null}
          {goal === 50 ? (
            <Text style={[ui.muted, { marginTop: 8 }]}>
              Service year so far: {clock(yearMinutes)} of 600 h
            </Text>
          ) : null}
          <View style={kit.buttons}>
            {QUICK.map((q) => (
              <Button key={q} quiet label={short(q)} onPress={() => void change({ add: { day: logDay, minutes: q } })} disabled={busy} />
            ))}
          </View>
          <View style={[kit.addRow, { marginTop: 10 }]}>
            <Field value={custom} onChangeText={setCustom} placeholder="Other, in hours: 1.5" keyboardType="decimal-pad" style={kit.grow} onSubmitEditing={addCustom} accessibilityLabel="Hours to add" />
            <Button label="Add" onPress={addCustom} disabled={busy || !custom.trim()} />
          </View>
          {current?.log.length ? (
            <TouchableOpacity onPress={() => void change({ undo: true })} hitSlop={8} accessibilityRole="button">
              <Text style={ui.muted}>
                Undo the last {clock(current.log[current.log.length - 1].minutes)} ({whenLabel(current.log[current.log.length - 1].day)})
              </Text>
            </TouchableOpacity>
          ) : null}
        </Card>
      ) : null}

      <Card title="Report">
        <Text style={styles.report} selectable>
          {report}
        </Text>
        <View style={kit.buttons}>
          <Button label={copied ? "Copied" : Platform.OS === "web" ? "Copy report" : "Share report"} onPress={() => void send()} />
        </View>
      </Card>

      <Card title="Pioneering?">
        <Text style={[ui.muted, { marginBottom: 8 }]}>Choose your monthly hours to keep count of time. Leave it on “No” if you don’t report hours.</Text>
        <Chips options={GOALS} value={String(goal) as (typeof GOALS)[number]} labels={{ "0": "No", "15": "15 h", "30": "30 h", "50": "50 h" }} onPick={(v) => setGoal(Number(v))} />
      </Card>
    </>
  );
}

function Visits() {
  const visits = useItems<Visit>("visit");
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [next, setNext] = useState("");
  const [study, setStudy] = useState<"visit" | "study">("visit");

  const sorted = [...visits.items].sort((a, b) => (a.next ?? "9999").localeCompare(b.next ?? "9999"));

  function start(v?: Visit) {
    setEditing(v?.id ?? "new");
    setName(v?.name ?? "");
    setNote(v?.note ?? "");
    setNext(v?.next ?? "");
    setStudy(v?.study ? "study" : "visit");
  }

  async function save() {
    if (!name.trim()) return;
    const data = { name: name.trim(), note, next: next || null, study: study === "study" };
    const ok = editing === "new" ? await visits.add(data) : await visits.update(editing!, data);
    if (ok) setEditing(null);
  }

  // Quick choices, since a date is nearly always within a couple of weeks.
  const soon = [
    { label: "Tomorrow", day: addDays(today(), 1) },
    { label: "In a week", day: addDays(today(), 7) },
    { label: "In 2 weeks", day: addDays(today(), 14) },
  ];

  const form = (
    <View style={styles.form}>
      <Field value={name} onChangeText={setName} placeholder="First name or a few words" accessibilityLabel="Who" />
      <Field value={note} onChangeText={setNote} placeholder="What you talked about, what to bring" multiline style={{ minHeight: 70 }} accessibilityLabel="Notes" />
      <Chips options={["visit", "study"] as const} value={study} labels={{ visit: "Return visit", study: "Bible study" }} onPick={setStudy} />
      <Text style={ui.muted}>Call again: {next ? whenLabel(next) : "not set"}</Text>
      <View style={[kit.chips, { marginBottom: 0 }]}>
        {soon.map((s) => (
          <Button key={s.label} quiet={next !== s.day} label={s.label} onPress={() => setNext(next === s.day ? "" : s.day)} />
        ))}
      </View>
      <View style={kit.buttons}>
        <Button label="Save" onPress={() => void save()} disabled={!name.trim()} />
        <Button quiet label="Cancel" onPress={() => setEditing(null)} />
      </View>
    </View>
  );

  return (
    <>
      <Problem text={visits.error} />
      {visits.loading ? <Loading /> : null}
      <Card title="Return visits">
        {!visits.loading && !visits.items.length && editing !== "new" ? <Empty>No one yet.</Empty> : null}
        {sorted.map((v) =>
          editing === v.id ? (
            <View key={v.id} style={kit.line}>
              {form}
              <ConfirmAction label="Delete" warning={`Delete the notes about ${v.name}?`} action="Delete" onConfirm={() => visits.remove(v.id)} />
            </View>
          ) : (
            <TouchableOpacity key={v.id} style={[styles.visit, kit.line]} onPress={() => start(v)} accessibilityRole="button">
              <Text style={kit.strong}>
                {v.name}
                {v.study ? <Text style={ui.muted}> · Bible study</Text> : null}
              </Text>
              {v.next ? <Text style={[ui.muted, v.next < today() && kit.late]}>Call again {whenLabel(v.next)}</Text> : null}
              {v.note ? (
                <Text style={ui.muted} numberOfLines={2}>
                  {v.note}
                </Text>
              ) : null}
            </TouchableOpacity>
          )
        )}
        {editing === "new" ? form : (
          <View style={kit.buttons}>
            <Button label="Add someone" onPress={() => start()} />
          </View>
        )}
      </Card>
      <Text style={ui.muted}>Keep only what you need to call again, and delete it when you no longer do. It’s saved in your account and never sent to the AI.</Text>
    </>
  );
}

export default function MinistryScreen() {
  const [view, setView] = useState<"month" | "visits">("month");
  return (
    <Screen title="Ministry">
      <Chips options={["month", "visits"] as const} value={view} labels={{ month: "This month", visits: "Return visits" }} onPick={setView} />
      {view === "month" ? <Month /> : <Visits />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  monthRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10, paddingHorizontal: 4 },
  month: { fontFamily: fonts.semiBold, fontSize: 17, color: "#000" },
  step: { width: 40, height: 40, borderRadius: 20, backgroundColor: "#f2f2f2", alignItems: "center", justifyContent: "center" },
  count: { fontFamily: fonts.bold, fontSize: 18, minWidth: 28, textAlign: "center" },
  hours: { fontFamily: fonts.bold, fontSize: 26, color: "#000" },
  report: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 23, color: "#222", backgroundColor: "#f7f7f8", borderRadius: 8, padding: 12 },
  visit: { paddingVertical: 10, gap: 2 },
  form: { gap: 8, paddingVertical: 8 },
});
