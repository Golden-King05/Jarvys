// One reminder or list item. Tap it to change it, add it to the calendar or delete it.
import React, { useState } from "react";
import { Text, TouchableOpacity, View } from "react-native";
import type { Task } from "../utils/useLife";
import { addToCalendar } from "../utils/ics";
import { today, whenLabel } from "../utils/when";
import { Chips, kit, Tick } from "./kit";
import { Button, Field, ui } from "./ui";

const REPEATS = ["", "daily", "weekly", "monthly", "yearly"] as const;

export default function TaskRow({
  task,
  onToggle,
  onSave,
  onRemove,
  showList,
}: {
  task: Task;
  onToggle: () => void;
  onSave?: (patch: Partial<Task>) => void;
  onRemove?: () => void;
  showList?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [repeat, setRepeat] = useState<Task["repeat"]>("");
  const [problem, setProblem] = useState("");
  const late = !task.done && !!task.due && task.due.slice(0, 10) < today();
  const details = [task.due ? whenLabel(task.due) : "", task.repeat ? `↻ ${task.repeat}` : "", showList ? task.list : ""].filter(Boolean).join(" · ");

  function toggleOpen() {
    if (!onSave) return;
    if (!open) {
      setTitle(task.title);
      setDate(task.due?.slice(0, 10) ?? "");
      setTime(task.due?.slice(11) ?? "");
      setRepeat(task.repeat);
      setProblem("");
    }
    setOpen(!open);
  }

  function save() {
    const d = date.trim();
    const t = time.trim();
    if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) return setProblem("Write the date like 2026-03-05.");
    if (t && !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) return setProblem("Write the time like 15:00.");
    if (!title.trim()) return setProblem("It needs a name.");
    onSave!({ title: title.trim(), due: d ? (t ? `${d}T${t}` : d) : null, repeat: d ? repeat : "" });
    setOpen(false);
  }

  return (
    <View style={kit.line}>
      <View style={kit.row}>
        <Tick on={task.done} onPress={onToggle} label={`${task.done ? "Not done" : "Done"}: ${task.title}`} />
        <TouchableOpacity style={kit.grow} onPress={toggleOpen} disabled={!onSave}>
          <Text style={[kit.text, task.done && kit.struck]}>{task.title}</Text>
          {details ? <Text style={[ui.muted, late && kit.late]}>{details}</Text> : null}
        </TouchableOpacity>
      </View>
      {open ? (
        <View style={{ paddingLeft: 36, paddingBottom: 12, gap: 8 }}>
          <Field value={title} onChangeText={setTitle} placeholder="What" />
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Field value={date} onChangeText={setDate} placeholder="2026-03-05" style={kit.grow} />
            <Field value={time} onChangeText={setTime} placeholder="15:00" style={{ width: 90 }} />
          </View>
          <Chips options={REPEATS} value={repeat} onPick={setRepeat} labels={{ "": "Once", daily: "Daily", weekly: "Weekly", monthly: "Monthly", yearly: "Yearly" }} />
          {problem ? <Text style={ui.error}>{problem}</Text> : null}
          <View style={[kit.buttons, { marginTop: 0 }]}>
            <Button label="Save" onPress={save} />
            {task.due ? <Button quiet label="Add to calendar" onPress={() => void addToCalendar(task.id, task.title, task.due!, task.repeat)} /> : null}
            {onRemove ? (
              <TouchableOpacity onPress={onRemove} style={{ marginLeft: "auto" }} hitSlop={8}>
                <Text style={ui.danger}>Delete</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}
