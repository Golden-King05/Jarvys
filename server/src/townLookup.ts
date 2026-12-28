// Finds a town for the weather, using Open-Meteo's own free lookup. The
// OpenStreetMap one refuses the hosted server, so it is only the fallback.
import { geocode, type GeoPoint } from "./geo.js";

const LOOKUP_URL = "https://geocoding-api.open-meteo.com/v1/search";

const US_STATES: Record<string, string> = Object.fromEntries(
  (
    "al:alabama,ak:alaska,az:arizona,ar:arkansas,ca:california,co:colorado,ct:connecticut,de:delaware,dc:district of columbia,fl:florida," +
    "ga:georgia,hi:hawaii,id:idaho,il:illinois,in:indiana,ia:iowa,ks:kansas,ky:kentucky,la:louisiana,me:maine,md:maryland," +
    "ma:massachusetts,mi:michigan,mn:minnesota,ms:mississippi,mo:missouri,mt:montana,ne:nebraska,nv:nevada,nh:new hampshire," +
    "nj:new jersey,nm:new mexico,ny:new york,nc:north carolina,nd:north dakota,oh:ohio,ok:oklahoma,or:oregon,pa:pennsylvania," +
    "ri:rhode island,sc:south carolina,sd:south dakota,tn:tennessee,tx:texas,ut:utah,vt:vermont,va:virginia,wa:washington," +
    "wv:west virginia,wi:wisconsin,wy:wyoming"
  )
    .split(",")
    .map((pair) => pair.split(":"))
);

interface Town {
  name: string;
  latitude: number;
  longitude: number;
  admin1?: string;
  country?: string;
  country_code?: string;
}

// "Springfield, IL" → the town and the part that says which one.
export function splitPlace(place: string): { name: string; hint: string } {
  const [first, ...rest] = place.split(",").map((p) => p.trim());
  if (rest.length) return { name: first, hint: rest.join(" ").toLowerCase() };
  const found = /^(.+?)\s+([a-z]{2})$/i.exec(first);
  if (found && US_STATES[found[2].toLowerCase()]) return { name: found[1], hint: found[2].toLowerCase() };
  return { name: first, hint: "" };
}

export function pickTown(towns: Town[], hint: string): Town | undefined {
  if (!hint) return towns[0];
  const words = hint.replace(/\b(usa|u\.s\.a?\.?|united states)\b/g, "").replace(/\s+/g, " ").trim();
  if (!words) return towns.find((t) => t.country_code === "US");
  const state = US_STATES[words.replace(/\./g, "")];
  if (words === "uk") return towns.find((t) => t.country_code === "GB");
  return towns.find((t) => {
    const region = t.admin1?.toLowerCase() ?? "";
    if (state) return t.country_code === "US" && region === state;
    return region === words || t.country?.toLowerCase() === words || t.country_code?.toLowerCase() === words;
  });
}

export async function findTown(place: string): Promise<GeoPoint | { error: string }> {
  const { name, hint } = splitPlace(place);
  try {
    const params = new URLSearchParams({ name, count: "30", language: "en", format: "json" });
    const res = await fetch(`${LOOKUP_URL}?${params}`, { signal: AbortSignal.timeout(10_000) });
    if (res.ok) {
      const town = pickTown(((await res.json()) as { results?: Town[] }).results ?? [], hint);
      if (town) {
        const where = [town.name, town.admin1, town.country_code === "US" ? "" : town.country].filter(Boolean).join(", ");
        return { name: where, lat: town.latitude, lon: town.longitude };
      }
    }
  } catch (err) {
    console.error("Town lookup failed:", err);
  }
  // A landmark or an address, rather than a town.
  return geocode(place);
}
