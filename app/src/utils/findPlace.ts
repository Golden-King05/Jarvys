// Where a place name is, for the timeline map. Asked straight from the device:
// the map service refuses lookups coming from our hosting provider. Only the
// place name is sent. Answers are remembered, and new ones are spaced out as
// the service requires.
import { Platform } from "react-native";

export type Point = { lat: number; lon: number } | null;

const KEY = "jarvys.places";
const memory: Record<string, Point> = (() => {
  try {
    return JSON.parse((Platform.OS === "web" && localStorage.getItem(KEY)) || "{}");
  } catch {
    return {};
  }
})();
let nextLookup = 0;

export async function findPlace(query: string): Promise<Point> {
  if (Object.hasOwn(memory, query)) return memory[query];
  const wait = Math.max(0, nextLookup - Date.now());
  nextLookup = Date.now() + wait + 1100;
  await new Promise((resolve) => setTimeout(resolve, wait));
  const res = await fetch(
    `https://nominatim.openstreetmap.org/search?${new URLSearchParams({ q: query, format: "json", limit: "1" })}`,
    // Browsers identify the site themselves.
    Platform.OS === "web" ? undefined : { headers: { "User-Agent": "Jarvys-personal-assistant/1.0" } }
  );
  if (!res.ok) throw new Error(`Place lookup failed (${res.status})`);
  const [top] = (await res.json()) as { lat: string; lon: string }[];
  memory[query] = top ? { lat: Number(top.lat), lon: Number(top.lon) } : null;
  try {
    if (Platform.OS === "web") localStorage.setItem(KEY, JSON.stringify(memory));
  } catch {
    // Without storage it is simply looked up again next time.
  }
  return memory[query];
}
