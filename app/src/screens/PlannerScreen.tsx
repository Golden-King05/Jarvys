// Reminders and lists.
import React, { useState } from "react";
import { Text, TouchableOpacity, View } from "react-native";
import ConfirmAction from "../components/ConfirmAction";
import DatesSection from "../components/DatesSection";
import { Card, Chip, Chips, Empty, kit, Loading, Problem, Screen } from "../components/kit";
import TaskRow from "../components/TaskRow";
import { Button, Field, ui } from "../components/ui";
import { useItems, type Task } from "../utils/useLife";
import { today } from "../utils/when";

const ALL = "Everything";
const STANDARD = ["To-do", "Shopping"];

const byDue = (a: Task, b: Task) => (a.due ?? "9999").localeCompare(b.due ?? "9999") || a.createdAt.localeCompare(b.createdAt);

// Set by a link elsewhere that wants a particular part of this screen.
let openOn: "todos" | "dates" = "todos";
export const openDates = () => void (openOn = "dates");

export default function PlannerScreen() {
  const [view, setView] = useState<"todos" | "dates">(() => {
    const first = openOn;
    openOn = "todos";
    return first;
  });
  return (
    <Screen title="Planner">
      <Chips options={["todos", "dates"] as const} value={view} labels={{ todos: "To-dos", dates: "Dates" }} onPick={setView} />
      {view === "todos" ? <Todos /> : <DatesSection />}
    </Screen>
  );
}

function Todos() {
  const tasks = useItems<Task>("task");
  const [list, setList] = useState(ALL);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [newList, setNewList] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);

  const lists = [...new Set([...STANDARD, ...tasks.items.map((t) => t.list), ...(list === ALL ? [] : [list])])];
  const shown = tasks.items.filter((t) => list === ALL || t.list === list);
  const open = shown.filter((t) => !t.done).sort(byDue);
  const done = shown.filter((t) => t.done).sort((a, b) => (b.doneOn ?? "").localeCompare(a.doneOn ?? ""));
  const day = today();
  const groups: [string, Task[]][] = [
    ["Overdue", open.filter((t) => t.due && t.due.slice(0, 10) < day)],
    ["Today", open.filter((t) => t.due?.slice(0, 10) === day)],
    ["Coming up", open.filter((t) => t.due && t.due.slice(0, 10) > day)],
    ["No date", open.filter((t) => !t.due)],
  ];

  async function add() {
    if (!text.trim() || busy) return;
    setBusy(true);
    const ok = await tasks.quick(text.trim(), list === ALL ? "" : list);
    if (ok) setText("");
    setBusy(false);
  }

  function startList() {
    const name = newList?.trim();
    if (name) setList(name.charAt(0).toUpperCase() + name.slice(1, 40));
    setNewList(null);
  }

  return (
    <>
      <View style={kit.chips}>
        {[ALL, ...lists].map((name) => (
          <Chip key={name} label={name} on={name === list} onPress={() => setList(name)} />
        ))}
        {newList === null ? <Chip label="+ List" onPress={() => setNewList("")} /> : null}
      </View>
      {newList !== null ? (
        <View style={kit.addRow}>
          <Field value={newList} onChangeText={setNewList} placeholder="List name" autoFocus style={kit.grow} onSubmitEditing={startList} />
          <Button label="Make" onPress={startList} disabled={!newList.trim()} />
          <Button quiet label="Cancel" onPress={() => setNewList(null)} />
        </View>
      ) : null}

      <View style={kit.addRow}>
        <Field
          value={text}
          onChangeText={setText}
          placeholder={list === "Shopping" ? "Add milk" : "Call Sam tomorrow at 3pm"}
          style={kit.grow}
          onSubmitEditing={add}
          accessibilityLabel="New item"
        />
        <Button label={busy ? "…" : "Add"} onPress={add} disabled={busy || !text.trim()} />
      </View>
      <Text style={[ui.muted, { marginBottom: 12 }]}>
        Say when in plain words (“Friday 9am”, “every month”). Tap an item to change it or put it in your phone’s calendar for an alert.
      </Text>

      <Problem text={tasks.error} />
      {tasks.loading ? <Loading /> : null}
      {!tasks.loading && !open.length ? <Empty>Nothing on this list.</Empty> : null}
      {groups.map(([name, items]) =>
        items.length ? (
          <Card key={name} title={name}>
            {items.map((t) => (
              <TaskRow
                key={t.id}
                task={t}
                showList={list === ALL}
                onToggle={() => void tasks.toggle(t.id)}
                onSave={(patch) => void tasks.update(t.id, patch)}
                onRemove={() => void tasks.remove(t.id)}
              />
            ))}
          </Card>
        ) : null
      )}

      {done.length ? (
        <>
          <TouchableOpacity onPress={() => setShowDone(!showDone)} style={{ paddingVertical: 8 }}>
            <Text style={ui.link}>
              {showDone ? "Hide" : "Show"} {done.length} done
            </Text>
          </TouchableOpacity>
          {showDone ? (
            <Card>
              {done.slice(0, 50).map((t) => (
                <TaskRow key={t.id} task={t} showList={list === ALL} onToggle={() => void tasks.toggle(t.id)} />
              ))}
              <ConfirmAction
                label="Clear done items"
                warning={`Delete ${done.length} finished item${done.length === 1 ? "" : "s"}${list === ALL ? "" : ` from ${list}`}? This can’t be undone.`}
                action="Delete them"
                onConfirm={async () => {
                  for (const t of done) await tasks.remove(t.id);
                }}
              />
            </Card>
          ) : null}
        </>
      ) : null}
    </>
  );
}
