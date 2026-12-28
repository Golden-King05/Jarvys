// A calendar file for one reminder, so the phone's own calendar can alert you.
import { Platform } from "react-native";
import { isIOS } from "./inventoryPhoto";
import { saveToDevice } from "./files";
import { addDays } from "./when";

const escape = (text: string) => text.replace(/[\\;,]/g, "\\$&").replace(/\r?\n/g, "\\n");
const compact = (due: string) => due.replace(/[-:]/g, "") + (due.length > 10 ? "00" : "");

export function calendarText(id: string, title: string, due: string, repeat: string, stamp = new Date()): string {
  const timed = due.length > 10;
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Jarvys//Reminders//EN",
    "BEGIN:VEVENT",
    `UID:${id}@jarvys`,
    `DTSTAMP:${stamp.toISOString().replace(/[-:]|\.\d{3}/g, "")}`,
    // No time zone: it means that time wherever the phone is.
    timed ? `DTSTART:${compact(due)}` : `DTSTART;VALUE=DATE:${compact(due)}`,
    ...(timed ? ["DURATION:PT30M"] : [`DTEND;VALUE=DATE:${compact(addDays(due, 1))}`]),
    `SUMMARY:${escape(title)}`,
    ...(repeat ? [`RRULE:FREQ=${repeat.toUpperCase()}`] : []),
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escape(title)}`,
    // All-day ones alert at 9 in the morning.
    `TRIGGER:${timed ? "PT0M" : "PT9H"}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

export async function addToCalendar(id: string, title: string, due: string, repeat: string) {
  const bytes = new TextEncoder().encode(calendarText(id, title, due, repeat));
  if (Platform.OS === "web" && isIOS()) {
    // Opening it (rather than saving it) is what brings up "Add to Calendar".
    const url = URL.createObjectURL(new Blob([bytes], { type: "text/calendar" }));
    const link = document.createElement("a");
    link.href = url;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return;
  }
  await saveToDevice({ name: "reminder.ics", mime: "text/calendar", bytes });
}
