// One important date: what, when it next comes round, and how long until then.
import React from "react";
import { Text, View } from "react-native";
import type { DateItem } from "../utils/useLife";
import { daysBetween, nextOccurrence, today, whenLabel } from "../utils/when";
import { kit } from "./kit";
import { ui } from "./ui";

export function howLong(next: string): string {
  const days = daysBetween(today(), next);
  return days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
}

// "turns 30" for a birthday, "5 years" otherwise, when the year is known.
function years(item: DateItem, next: string): string {
  const count = Number(next.slice(0, 4)) - Number(item.day.slice(0, 4));
  if (!item.yearly || item.day.startsWith("0000") || count <= 0) return "";
  return /birthday/i.test(item.title) ? `turns ${count}` : `${count} year${count === 1 ? "" : "s"}`;
}

export default function DateRow({ item, children }: { item: DateItem; children?: React.ReactNode }) {
  const next = nextOccurrence(item.day, item.yearly);
  const extra = next ? years(item, next) : "";
  return (
    <View style={[kit.row, kit.line]}>
      <View style={kit.grow}>
        <Text style={kit.text}>{item.title}</Text>
        <Text style={ui.muted}>
          {next ? `${whenLabel(next)} · ${howLong(next)}` : `${whenLabel(item.day)} · passed`}
          {extra ? ` · ${extra}` : ""}
        </Text>
      </View>
      {children}
    </View>
  );
}
