// The day at a glance.
import React, { useCallback, useEffect, useState } from "react";
import { Linking, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { api, type Forecast } from "../api";
import { useAuth } from "../AuthContext";
import { Card, Empty, kit, Loading, Problem, Screen, Tick, Bar } from "../components/kit";
import TaskRow from "../components/TaskRow";
import CongregationCard from "../components/CongregationCard";
import { openDates } from "./PlannerScreen";
import { openVerses } from "./ReadingScreen";
import DateRow from "../components/DateRow";
import { byNext } from "../components/DatesSection";
import { isDue } from "../components/MemoryVerses";
import { Button, Field, ui } from "../components/ui";
import { BOOKS, chapterUrl, dailyTextUrl, meetingsUrl, nextChapter } from "../utils/jw";
import { useItems, type DateItem, type Expense, type Habit, type Task, type Verse, type Visit } from "../utils/useLife";
import { useReading } from "../utils/useReading";
import { useCity } from "../utils/useCity";
import { addDays, fromDay, greeting, nextOccurrence, today, whenLabel } from "../utils/when";

export type Jump = "planner" | "reading" | "ministry" | "trackers";

function Weather({ city, onSetCity }: { city: string; onSetCity: (city: string) => Promise<void> }) {
  const { baseUrl, token } = useAuth();
  const [forecast, setForecast] = useState<Forecast | null>(null);
  const [problem, setProblem] = useState("");
  const [editing, setEditing] = useState(false);
  const [typed, setTyped] = useState("");

  useEffect(() => {
    let current = true;
    setForecast(null);
    setProblem("");
    if (!city || !token) return;
    api
      .getWeather(baseUrl, token, city)
      .then((f) => current && setForecast(f))
      .catch((e) => current && setProblem(e instanceof Error ? e.message : "Couldn't get the weather"));
    return () => {
      current = false;
    };
  }, [baseUrl, token, city]);

  async function save() {
    if (!typed.trim()) return;
    await onSetCity(typed.trim());
    setEditing(false);
  }

  if (!city || editing) {
    return (
      <Card title="Weather">
        <Text style={[ui.muted, { marginBottom: 8 }]}>Which town should I show?</Text>
        <View style={kit.addRow}>
          <Field value={typed} onChangeText={setTyped} placeholder="Town, State" style={kit.grow} onSubmitEditing={save} />
          <Button label="Save" onPress={save} disabled={!typed.trim()} />
        </View>
      </Card>
    );
  }

  const now = forecast?.days[0];
  return (
    <Card
      title={forecast?.location ?? city}
      action="Change"
      onAction={() => {
        setTyped(city);
        setEditing(true);
      }}
    >
      <Problem text={problem} />
      {!forecast && !problem ? <Loading /> : null}
      {now ? (
        <>
          <Text style={kit.text}>
            {now.icon} {Math.round(now.highF)}° / {Math.round(now.lowF)}° · {now.condition}
            {now.precipitationChance ? ` · ${now.precipitationChance}% rain` : ""}
          </Text>
          <View style={{ flexDirection: "row", marginTop: 10, gap: 8 }}>
            {forecast!.days.slice(1).map((d) => (
              <View key={d.date} style={[kit.grow, { alignItems: "center" }]}>
                <Text style={ui.muted}>{fromDay(d.date).toLocaleDateString(undefined, { weekday: "short" })}</Text>
                <Text style={{ fontSize: 20 }}>{d.icon}</Text>
                <Text style={ui.muted}>
                  {Math.round(d.highF)}° / {Math.round(d.lowF)}°
                </Text>
              </View>
            ))}
          </View>
        </>
      ) : null}
    </Card>
  );
}

function LinkRow({ icon, label, url }: { icon: keyof typeof Ionicons.glyphMap; label: string; url: string }) {
  return (
    <TouchableOpacity style={[kit.row, kit.line]} onPress={() => void Linking.openURL(url)} accessibilityRole="link">
      <Ionicons name={icon} size={20} color="#2471a3" />
      <Text style={[kit.text, kit.grow]}>{label}</Text>
      <Ionicons name="open-outline" size={16} color="#999" />
    </TouchableOpacity>
  );
}

export default function TodayScreen({ onOpen }: { onOpen: (screen: Jump) => void }) {
  const day = today();
  const tasks = useItems<Task>("task");
  const habits = useItems<Habit>("habit");
  const expenses = useItems<Expense>("expense");
  const budget = useItems<{ id: string; monthly: number }>("budget");
  const { reading, mark } = useReading();
  const dates = useItems<DateItem>("date");
  const verses = useItems<Verse>("verse");
  const visits = useItems<Visit>("visit");
  const callOn = visits.items.filter((v) => v.next && v.next <= day);
  const comingDates = dates.items.filter((d) => (nextOccurrence(d.day, d.yearly) ?? "9999") <= addDays(day, 30)).sort(byNext);
  const toReview = verses.items.filter((v) => isDue(v)).length;
  const { city, setCity } = useCity();

  const open = tasks.items.filter((t) => !t.done);
  const due = open.filter((t) => t.due && t.due.slice(0, 10) <= day).sort((a, b) => a.due!.localeCompare(b.due!));
  const soon = open
    .filter((t) => t.due && t.due.slice(0, 10) > day && t.due.slice(0, 10) <= addDays(day, 7))
    .sort((a, b) => a.due!.localeCompare(b.due!))
    .slice(0, 5);
  const month = day.slice(0, 7);
  const spent = expenses.items.filter((e) => e.day.startsWith(month)).reduce((n, e) => n + e.amount, 0);
  const limit = budget.items[0]?.monthly ?? 0;
  const next = reading ? nextChapter(reading) : null;
  const nextName = next ? `${BOOKS[next.book - 1].name} ${next.chapter}` : "";

  const toggleHabit = useCallback(
    (h: Habit) => void habits.update(h.id, { days: h.days.includes(day) ? h.days.filter((d) => d !== day) : [...h.days, day] }),
    [habits, day]
  );

  return (
    <Screen title={greeting()}>
      <Text style={[ui.muted, { marginTop: -8, marginBottom: 12 }]}>
        {fromDay(day).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}
      </Text>

      <Weather city={city} onSetCity={setCity} />

      <Card title="Due" action="Planner" onAction={() => onOpen("planner")}>
        <Problem text={tasks.error} />
        {tasks.loading ? <Loading /> : null}
        {!tasks.loading && !due.length ? <Empty>Nothing due today.</Empty> : null}
        {due.map((t) => (
          <TaskRow key={t.id} task={t} onToggle={() => void tasks.toggle(t.id)} />
        ))}
        {soon.length ? (
          <>
            <Text style={[ui.muted, { marginTop: 10 }]}>Coming up</Text>
            {soon.map((t) => (
              <View key={t.id} style={[kit.row, kit.line]}>
                <Text style={[kit.text, kit.grow]}>{t.title}</Text>
                <Text style={ui.muted}>{whenLabel(t.due!)}</Text>
              </View>
            ))}
          </>
        ) : null}
      </Card>

      {comingDates.length ? (
        <Card
          title="Coming up"
          action="Dates"
          onAction={() => {
            openDates();
            onOpen("planner");
          }}
        >
          {comingDates.map((d) => (
            <DateRow key={d.id} item={d} />
          ))}
        </Card>
      ) : null}

      <Card title="Spiritual" action="Bible reading" onAction={() => onOpen("reading")}>
        <LinkRow icon="sunny-outline" label="Today's text" url={dailyTextUrl(day)} />
        <LinkRow icon="people-outline" label="This week's meetings" url={meetingsUrl(day)} />
        {toReview ? (
          <TouchableOpacity
            style={[kit.row, kit.line]}
            onPress={() => {
              openVerses();
              onOpen("reading");
            }}
            accessibilityRole="button"
          >
            <Ionicons name="school-outline" size={20} color="#2471a3" />
            <Text style={[kit.text, kit.grow]}>
              {toReview} memory verse{toReview === 1 ? "" : "s"} to review
            </Text>
            <Ionicons name="chevron-forward" size={16} color="#999" />
          </TouchableOpacity>
        ) : null}
        {callOn.length ? (
          <TouchableOpacity style={[kit.row, kit.line]} onPress={() => onOpen("ministry")} accessibilityRole="button">
            <Ionicons name="walk-outline" size={20} color="#2471a3" />
            <Text style={[kit.text, kit.grow]}>Call again on {callOn.map((v) => v.name).join(", ")}</Text>
            <Ionicons name="chevron-forward" size={16} color="#999" />
          </TouchableOpacity>
        ) : null}
        {next ? (
          <>
            <LinkRow icon="book-outline" label={`Read ${nextName}`} url={chapterUrl(next.book, next.chapter)} />
            <View style={kit.buttons}>
              <Button quiet label={`I read ${nextName}`} onPress={() => void mark(next.book, [next.chapter], true)} />
            </View>
          </>
        ) : null}
      </Card>

      <CongregationCard />

      <Card title="Habits" action="Trackers" onAction={() => onOpen("trackers")}>
        <Problem text={habits.error} />
        {!habits.loading && !habits.items.length ? <Empty>Add a habit in Trackers and tick it off here.</Empty> : null}
        {habits.items.map((h) => (
          <View key={h.id} style={[kit.row, kit.line]}>
            <Tick on={h.days.includes(day)} onPress={() => toggleHabit(h)} label={h.name} />
            <Text style={[kit.text, kit.grow]}>{h.name}</Text>
          </View>
        ))}
      </Card>

      <Card title="Spending this month" action="Details" onAction={() => onOpen("trackers")}>
        <Text style={kit.strong}>
          ${spent.toFixed(2)}
          {limit ? <Text style={kit.text}> of ${limit.toFixed(0)}</Text> : null}
        </Text>
        {limit ? <Bar part={spent / limit} color={spent > limit ? "#c0392b" : "#27ae60"} style={{ marginTop: 8 }} /> : null}
      </Card>
    </Screen>
  );
}
