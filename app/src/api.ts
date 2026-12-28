import { Platform } from "react-native";
import { localNow } from "./utils/when";
export class ApiError extends Error {}

export interface Forecast {
  location: string;
  days: { date: string; highF: number; lowF: number; condition: string; icon: string; precipitationChance: number }[];
}

export interface AssistantSettings {
  assistantName: string;
  instructions: string;
  preferences: Record<string, unknown>;
  preferredProvider: Provider;
  updatedAt: string;
}

export interface ChatUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  contextWindow: number;
}

export interface DailyRateLimit {
  limitRequests: number;
  remainingRequests: number;
}

export interface ThinkingRequest {
  reason: string;
}

export type Provider = "groq" | "gemini" | "local";

export type AppCommand = { type: "timer"; ms: number; label: string } | { type: "stopTimer" } | { type: "open"; screen: string };

export interface RomanoStatus {
  connected: boolean;
  // What chat's AI may read.
  bible: boolean;
  study: boolean;
  congregation: boolean;
}

export interface CongregationSummary {
  congregation: string;
  meetings: { date: string; kind: "midweek" | "weekend"; study: string; parts: string[] }[];
  talks: { date: string; speaker: string; outline: string; title: string; occasion: string }[];
  myTalks: { date: string; outline: string; title: string; hall: string }[];
}

export interface HomeStatus {
  paired: boolean;
  online: boolean;
  lastSeen: string | null;
  models: string[];
  model: string;
  cloudFallback: boolean;
}

// A structured label on a point — a header (e.g. "architecture") and a value
// (e.g. "Victorian"), so the same header naturally accumulates consistent
// values across points instead of drifting into near-duplicate headers.
export interface PointTag {
  key: string;
  value: string;
}

export type TagValueKind = "enum" | "format" | "freeText";

// The app's own documented tag vocabulary (start_date, building,
// brand_historic_location, ...) — powers the tag editor's autofill. "enum"
// is a closed set to pick from (values); "format"/"freeText" are free-typed
// with a hint shown as a placeholder.
export interface TagDefinition {
  key: string;
  kind: TagValueKind;
  values?: string[];
  hint?: string;
}

export interface MapPoint {
  // Only present when this point mirrors a saved Point (from the /points
  // list) — lets the map know it's editable/draggable, since an ephemeral
  // result (e.g. a distance endpoint) has nowhere to persist a drag to.
  id?: string;
  label: string;
  lat: number;
  lon: number;
  address?: string;
  icon?: string;
  category?: string;
  subcategory?: string;
  urls?: string[];
  blurb?: string;
  tags?: PointTag[];
}

export type RegionType = "us_state" | "country";
export type RegionStatus = "green" | "yellow" | "red";

export interface RegionMapData {
  name: string;
  geometry: { type: string; coordinates: unknown };
  status?: RegionStatus;
}

export interface MapData {
  kind: "places" | "distance" | "landmark" | "regions" | "point_suggestion" | "flights";
  points: MapPoint[];
  distanceMiles?: number;
  distanceKm?: number;
  regionType?: RegionType;
  regions?: RegionMapData[];
  verified?: boolean;
}

// A request to turn a map layer on or off — the assistant can ask for this,
// but the layer state itself lives entirely on the client.
export interface LayerCommand {
  layer: "radar" | "timezones" | "pins" | "flights" | "wikipedia";
  enabled: boolean;
}

export interface MapBoundingBox {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface GeocodeResult {
  name: string;
  lat: number;
  lon: number;
}

export type OsmElementType = "node" | "way" | "relation";

// A single tagged OpenStreetMap element — a node, way, or relation with at
// least a name — as returned by the map's "OpenStreetMap" layer query.
export interface OsmElement {
  osmType: OsmElementType;
  osmId: number;
  lat: number;
  lon: number;
  tags: Record<string, string>;
}

// --- JLOSME (in-app OSM editor) -----------------------------------------

export type OsmEditorAction = "none" | "create" | "modify" | "delete";

export interface OsmEditorNodeGeometry {
  lat: number;
  lon: number;
}
export interface OsmEditorWayGeometry {
  nodeIds: number[];
}
export interface OsmEditorRelationMember {
  type: OsmElementType;
  ref: number;
  role: string;
}
export interface OsmEditorRelationGeometry {
  members: OsmEditorRelationMember[];
}
export type OsmEditorGeometry = OsmEditorNodeGeometry | OsmEditorWayGeometry | OsmEditorRelationGeometry;

// One node/way/relation in the editor's local working set — either
// downloaded from OpenStreetMap via Overpass or created here and not yet
// uploaded (a negative `id`). `action` says what, if anything, needs to be
// uploaded: 'none' (clean, matches OSM), 'create'/'modify'/'delete'
// (pending).
export interface OsmEditorElement {
  type: OsmElementType;
  id: number;
  version: number | null;
  action: OsmEditorAction;
  tags: Record<string, string>;
  geometry: OsmEditorGeometry;
}

export type OsmEditorArea =
  | { kind: "bbox"; south: number; west: number; north: number; east: number }
  | { kind: "polygon"; points: { lat: number; lon: number }[] };

export type OsmUploadTarget = "sandbox" | "production";

export interface OsmUploadResult {
  ok: true;
  changesetId: number;
  target: OsmUploadTarget;
  created: number;
  modified: number;
  deleted: number;
}

export interface WikipediaArticle {
  pageid: number;
  title: string;
  extract: string;
  url: string;
}

// Several geotagged articles sitting close enough together to render as one
// pin — the client cycles through `articles` on tap rather than stacking a
// marker per article.
export interface WikipediaCluster {
  lat: number;
  lon: number;
  articles: WikipediaArticle[];
}

// Barcode inventory — a user's own catalog of physical items, sorted into
// categories, each wearing a locally-generated barcode (see barcode128.ts)
// that scanning looks up to flip checkedOut on and off.
export interface InventoryCategory {
  id: string;
  name: string;
  createdAt: string;
}

export interface InventoryItem {
  id: string;
  categoryId: string | null;
  name: string;
  barcode: string;
  photoBase64: string | null;
  photoMime: string | null;
  checkedOut: boolean;
  checkedOutAt: string | null;
  createdAt: string;
}

export interface ChatFile {
  id: string;
  name: string;
  mime: string;
  size: number;
}

export interface FileFormat {
  ext: string;
  label: string;
  category: string;
  mime: string;
  to: string[];
  maxMb: number;
}

export interface ChatResponse {
  // Files made while answering, such as a converted copy.
  attachments?: ChatFile[];
  reply: string | null;
  usage: ChatUsage | null;
  compressed: boolean;
  droppedMessages: number;
  rateLimit: DailyRateLimit | null;
  thinkingRequest: ThinkingRequest | null;
  provider: Provider | null;
  providerNote: string | null;
  mapData: MapData | null;
  layerCommand: LayerCommand | null;
  // A timer to start or a screen to open.
  appCommand?: AppCommand | null;
  toolsUsed: string[];
  // Tools that were called but came back empty-handed this turn — an
  // upstream API erroring, or a map lookup (find_saved_point/
  // find_points_by_tag) that found nothing. A tool name can appear in both
  // this and toolsUsed if it was called more than once with different
  // outcomes.
  toolsFailed: string[];
}

export interface StoredMessage {
  attachments?: ChatFile[];
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  mapData: MapData | null;
  toolsUsed: string[];
  toolsFailed: string[];
}

// A saved pin — user-placed, imported from a URL, or auto-backed-up from
// something the assistant found.
export interface Point {
  id: string;
  name: string;
  category: string;
  subcategory: string;
  icon: string;
  lat: number;
  lon: number;
  urls: string[];
  blurb: string;
  source: string;
  tags: PointTag[];
  createdAt: string;
}

// A saved Point and an in-flight MapPoint from a fresh search share some
// field names (icon, category...) but a MapPoint's `id` is optional and
// present only when it mirrors a saved Point, so "id" in p alone doesn't
// reliably discriminate the union — createdAt only ever exists on Point.
export function isSavedPoint(p: Point | MapPoint): p is Point {
  return "createdAt" in p;
}

export interface NewPoint {
  name: string;
  category?: string;
  subcategory?: string;
  icon?: string;
  lat: number;
  lon: number;
  urls?: string[];
  blurb?: string;
  tags?: PointTag[];
}

export interface ImportPointFromUrl {
  url: string;
  lat?: number;
  lon?: number;
  name?: string;
  category?: string;
  subcategory?: string;
  icon?: string;
  tags?: PointTag[];
}

export type ImportPointResult = { needsLocation: true; name: string } | { needsLocation: false; point: Point };

// Render's free tier spins the server down when idle and takes up to ~50s
// to cold-start the next request — comfortably longer than a browser's own
// default network timeout, which surfaces as an opaque "Load failed" with
// no indication of what actually happened. An explicit timeout here lets us
// show a clear, actionable message instead for that case, and for a plain
// network drop (fetch throws a TypeError with no HTTP response at all).
const REQUEST_TIMEOUT_MS = 55000;

// A caller-supplied signal (e.g. a Cancel button) aborts the same way a
// timeout does, but should surface as a quiet cancellation rather than an
// error banner — callers check `ApiError.cancelled` to tell the two apart.
export class CancelledError extends ApiError {
  cancelled = true as const;
}

let onSessionEnded: ((failedToken: string) => void) | null = null;

export function setSessionEndedHandler(handler: typeof onSessionEnded) {
  onSessionEnded = handler;
}

export interface FamilyFact {
  date?: string;
  place?: string;
}

export interface FamilyPerson {
  id: string;
  given: string;
  surname: string;
  suffix?: string;
  title?: string;
  sex?: "M" | "F";
  birth?: FamilyFact;
  death?: FamilyFact;
  burial?: FamilyFact;
  father?: string;
  mother?: string;
  spouses: { id: string; married?: FamilyFact; divorced?: boolean }[];
  children: string[];
  doubts?: { parent: "father" | "mother"; text: string }[];
}

export interface FamilyTree {
  rootId: string;
  people: Record<string, FamilyPerson>;
}

export interface FamilyTreeChange {
  id: number;
  author: string;
  summary: string;
  reason: string;
  createdAt: string;
}

export type PersonMark = "story" | "important";

// How sure anyone is that a person belongs where the tree puts them.
export interface Confidence {
  percent: number;
  reason: string;
  author: string;
}

export interface FamilyTreeView {
  marks: Record<string, PersonMark[]>;
  confidence?: Record<string, Confidence>;
  tree: FamilyTree | null;
  helperEmail: string | null;
  jarvysAccess: boolean;
  changes: FamilyTreeChange[];
}

export interface ProfileFile {
  id: number;
  kind: "document" | "image";
  title: string;
  date: string;
  description: string;
  mime: string;
  thumb: string;
  // What the highlights of this person on it say.
  notes: string;
  pages: number;
}

export interface TimelineEntry {
  eventId?: number;
  fileId?: number;
  date: string;
  title: string;
  details: string;
  place: string;
  author?: string;
  thumb?: string;
}

export interface FamilyProfile {
  marks: PersonMark[];
  confidence?: Confidence | null;
  personId: string;
  summary: string;
  story: string;
  canRestore: boolean;
  updatedBy: string | null;
  timeline: TimelineEntry[];
  files: ProfileFile[];
}

export interface FamilyFile {
  id: number;
  kind: ProfileFile["kind"];
  title: string;
  date: string;
  description: string;
  mime: string;
  dataUri: string;
  page: number;
  pages: number;
  highlights: { id: number; page: number; personId: string; x: number; y: number; w: number; h: number; note: string; author: string }[];
}

const personPath = (personId: string) => `/genealogy/people/${encodeURIComponent(personId)}`;

async function request<T>(
  baseUrl: string,
  path: string,
  options: { method?: string; token?: string; body?: unknown; signal?: AbortSignal; timeoutMs?: number } = {}
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? REQUEST_TIMEOUT_MS);
  const externalSignal = options.signal;
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener("abort", onExternalAbort);

  let res: Response;
  try {
    res = await fetch(`${baseUrl}${path}`, {
      method: options.method ?? "GET",
      headers: {
        "Content-Type": "application/json",
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") {
      if (externalSignal?.aborted) {
        throw new CancelledError("Cancelled.");
      }
      throw new ApiError("The server is taking a while to respond (it may be waking up) — please try again.");
    }
    throw new ApiError("Couldn't reach the server — check your connection and try again.");
  } finally {
    clearTimeout(timeout);
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (data.code === "session_expired" && options.token) onSessionEnded?.(options.token);
    throw new ApiError(data.error ?? `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  // Used only to "wake" Render's free-tier server (spun down after
  // inactivity, ~50s+ to cold-start) before the user's first real message —
  // a plain fetch with a generous timeout, resolving to a boolean rather
  // than throwing, since a slow health check isn't itself a user-facing
  // error the way a failed chat request is.
  checkHealth: async (baseUrl: string): Promise<boolean> => {
    try {
      const res = await fetch(`${baseUrl}/health`, { signal: AbortSignal.timeout(60000) });
      return res.ok;
    } catch {
      return false;
    }
  },

  register: (baseUrl: string, email: string, password: string) =>
    request<{ token: string; user: { id: string; email: string } }>(baseUrl, "/auth/register", {
      method: "POST",
      body: { email, password },
    }),

  login: (baseUrl: string, email: string, password: string) =>
    request<{ token: string; user: { id: string; email: string } }>(baseUrl, "/auth/login", {
      method: "POST",
      body: { email, password },
    }),

  changePassword: (baseUrl: string, token: string, currentPassword: string, newPassword: string) =>
    request<{ ok: boolean; token?: string }>(baseUrl, "/auth/password", {
      method: "PUT",
      token,
      body: { currentPassword, newPassword },
    }),

  getSettings: (baseUrl: string, token: string) =>
    request<AssistantSettings>(baseUrl, "/assistant/settings", { token }),

  updateSettings: (baseUrl: string, token: string, patch: Partial<AssistantSettings>) =>
    request<AssistantSettings>(baseUrl, "/assistant/settings", {
      method: "PUT",
      token,
      body: patch,
    }),

  chat: (
    baseUrl: string,
    token: string,
    message: string,
    forceReasoningEffort?: "default" | "none",
    files: { fileIds?: string[]; contextFileIds?: string[] } = {}
  ) =>
    request<ChatResponse>(baseUrl, "/assistant/chat", {
      method: "POST",
      token,
      body: { message, forceReasoningEffort, ...files, now: localNow() },
      // Reading a file, or a slow model at home, can take a while.
      timeoutMs: 285000,
    }),

  uploadFile: (baseUrl: string, token: string, name: string, dataBase64: string) =>
    request<ChatFile>(baseUrl, "/files", { method: "POST", token, body: { name, dataBase64 }, timeoutMs: 180000 }),

  getFile: (baseUrl: string, token: string, id: string) =>
    request<{ name: string; mime: string; size: number; dataBase64: string }>(baseUrl, `/files/${id}`, { token, timeoutMs: 180000 }),

  getFormats: (baseUrl: string, token: string) => request<{ formats: FileFormat[] }>(baseUrl, "/files/formats", { token }),

  // Sent and received as plain bytes, so large files fit.
  convertFile: async (
    baseUrl: string,
    token: string,
    name: string,
    body: Blob | Uint8Array,
    to: string
  ): Promise<{ name: string; mime: string; size: number } & ({ blob: Blob } | { bytes: Uint8Array })> => {
    let res: Response;
    try {
      res = await fetch(`${baseUrl}/files/convert`, {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          Authorization: `Bearer ${token}`,
          "X-File-Name": encodeURIComponent(name),
          "X-Convert-To": to,
        },
        body: body as BodyInit,
        // A big file on a slow connection, then a slow conversion.
        signal: AbortSignal.timeout(12 * 60_000),
      });
    } catch {
      throw new ApiError("The connection dropped before it finished. Check your signal and try again.");
    }
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      if (data.code === "session_expired") onSessionEnded?.(token);
      throw new ApiError(data.error ?? "The server couldn't finish that one. It may be too big for it.");
    }
    const made = decodeURIComponent(res.headers.get("x-file-name") ?? `converted.${to}`);
    const mime = res.headers.get("content-type")?.split(";")[0] ?? "application/octet-stream";
    if (Platform.OS === "web") {
      const blob = await res.blob();
      return { name: made, mime, size: blob.size, blob };
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    return { name: made, mime, size: bytes.length, bytes };
  },

  clearMessages: (baseUrl: string, token: string) => request<void>(baseUrl, "/assistant/messages", { method: "DELETE", token }),

  // Index Romano (server: routes/romano.ts).
  romanoStatus: (baseUrl: string, token: string) => request<RomanoStatus>(baseUrl, "/romano/status", { token }),
  romanoConnect: (baseUrl: string, token: string) => request<{ url: string }>(baseUrl, "/romano/connect", { method: "POST", token }),
  romanoFinish: (baseUrl: string, token: string, ticket: string) => request<RomanoStatus>(baseUrl, "/romano/finish", { method: "POST", token, body: { ticket } }),
  romanoSettings: (baseUrl: string, token: string, changes: Partial<RomanoStatus>) => request<RomanoStatus>(baseUrl, "/romano/settings", { method: "PUT", token, body: changes }),
  romanoRemove: (baseUrl: string, token: string) => request<void>(baseUrl, "/romano", { method: "DELETE", token }),
  romanoSummary: (baseUrl: string, token: string) => request<CongregationSummary>(baseUrl, `/romano/summary?now=${localNow()}`, { token, timeoutMs: 90000 }),

  addDate: <T>(baseUrl: string, token: string, title: string, when: string, yearly: boolean) =>
    request<T>(baseUrl, "/life/dates", { method: "POST", token, body: { title, when, yearly, now: localNow() } }),
  addVerse: <T>(baseUrl: string, token: string, reference: string, text: string) => request<T>(baseUrl, "/life/verses", { method: "POST", token, body: { reference, text } }),
  ministry: <T>(baseUrl: string, token: string, change: { month: string; shared?: boolean; studies?: number; add?: { day: string; minutes: number }; undo?: boolean }) =>
    request<T>(baseUrl, "/life/ministry", { method: "POST", token, body: change }),

  // The user's own AI (server: routes/bridge.ts).
  homeStatus: (baseUrl: string, token: string) => request<HomeStatus>(baseUrl, "/bridge/status", { token }),
  homeCode: (baseUrl: string, token: string) => request<{ code: string }>(baseUrl, "/bridge/code", { method: "POST", token }),
  homeSettings: (baseUrl: string, token: string, changes: { model?: string; cloudFallback?: boolean }) =>
    request<HomeStatus>(baseUrl, "/bridge/settings", { method: "PUT", token, body: changes }),
  homeRemove: (baseUrl: string, token: string) => request<void>(baseUrl, "/bridge", { method: "DELETE", token }),
  homeTest: (baseUrl: string, token: string) => request<{ reply: string; seconds: number }>(baseUrl, "/bridge/test", { method: "POST", token, timeoutMs: 285000 }),

  // Reminders, notes, habits and the rest (server: routes/life.ts).
  lifeList: <T>(baseUrl: string, token: string, kind: string) => request<{ items: T[] }>(baseUrl, `/life/items/${kind}`, { token }),
  lifeAdd: <T>(baseUrl: string, token: string, kind: string, data: object) =>
    request<T>(baseUrl, `/life/items/${kind}`, { method: "POST", token, body: data }),
  lifeUpdate: <T>(baseUrl: string, token: string, id: string, patch: object) =>
    request<T>(baseUrl, `/life/item/${id}`, { method: "PATCH", token, body: patch }),
  lifeRemove: (baseUrl: string, token: string, id: string) => request<void>(baseUrl, `/life/item/${id}`, { method: "DELETE", token }),
  lifeQuick: <T>(baseUrl: string, token: string, text: string, now: string, list: string) =>
    request<T>(baseUrl, "/life/quick", { method: "POST", token, body: { text, now, list } }),
  lifeToggle: <T>(baseUrl: string, token: string, id: string, now: string) =>
    request<T>(baseUrl, `/life/tasks/${id}/toggle`, { method: "POST", token, body: { now } }),
  markChapters: <T>(baseUrl: string, token: string, book: number, chapters: number[], read: boolean) =>
    request<T>(baseUrl, "/life/reading", { method: "POST", token, body: { book, chapters, read } }),
  setBudget: (baseUrl: string, token: string, monthly: number) =>
    request<{ monthly: number }>(baseUrl, "/life/budget", { method: "PUT", token, body: { monthly } }),
  getWeather: (baseUrl: string, token: string, city: string) =>
    request<Forecast>(baseUrl, `/life/weather?city=${encodeURIComponent(city)}`, { token }),
  convertMoney: (baseUrl: string, token: string, amount: number, from: string, to: string) =>
    request<{ result: number; rate: number; date: string }>(baseUrl, `/life/money?amount=${amount}&from=${from}&to=${to}`, { token }),
  getBackup: (baseUrl: string, token: string) => request<object>(baseUrl, "/life/backup", { token }),

  getMessages: (baseUrl: string, token: string) =>
    request<{ messages: StoredMessage[] }>(baseUrl, "/assistant/messages", { token }),

  transcribe: (baseUrl: string, token: string, audioBase64: string, mimeType: string) =>
    request<{ text: string }>(baseUrl, "/assistant/transcribe", {
      method: "POST",
      token,
      body: { audioBase64, mimeType },
    }),

  getPoints: (baseUrl: string, token: string) => request<{ points: Point[] }>(baseUrl, "/points", { token }),

  // Every tag header already in use across the account's points — powers the
  // "pick an existing header" suggestions in the tag editor so headers
  // naturally stay consistent instead of drifting into near-duplicates.
  getTagKeys: (baseUrl: string, token: string) => request<{ keys: string[] }>(baseUrl, "/points/tags", { token }),

  // The app's own documented tag vocabulary — powers the tag editor's
  // autofill (a known header offers its real values or a format hint
  // instead of a blank free-text box).
  getTagDefinitions: (baseUrl: string, token: string) =>
    request<{ definitions: TagDefinition[] }>(baseUrl, "/points/tag-definitions", { token }),

  // Live aircraft within a map viewport, pre-formatted as ready-to-render
  // points — backs the "Live flights" layer.
  getFlights: (baseUrl: string, token: string, box: MapBoundingBox) =>
    request<{ points: MapPoint[] }>(
      baseUrl,
      `/flights?south=${box.south}&west=${box.west}&north=${box.north}&east=${box.east}`,
      { token }
    ),

  // Nearby geotagged Wikipedia articles, pre-clustered by proximity — backs
  // the "Wikipedia" layer.
  getNearbyWikipedia: (baseUrl: string, token: string, box: MapBoundingBox, limit = 60) =>
    request<{ clusters: WikipediaCluster[]; areaTooLarge: boolean }>(
      baseUrl,
      `/wikipedia/nearby?south=${box.south}&west=${box.west}&north=${box.north}&east=${box.east}&limit=${limit}`,
      { token }
    ),

  // A direct "find this place" lookup — backs the map's search bar.
  geocode: (baseUrl: string, token: string, query: string) =>
    request<GeocodeResult>(baseUrl, `/geocode?q=${encodeURIComponent(query)}`, { token }),

  // Every named OSM node/way/relation in a viewport — backs the map's
  // "OpenStreetMap" layer. Called on demand (its "Query" button), not
  // polled, since browsing raw OSM data is a deliberate action rather than
  // something that should keep re-fetching as the map moves. `categories`
  // (from OSM_CATEGORY_OPTIONS, the layer's own settings gear) narrows the
  // query to just those OSM keys instead of every named element, which is
  // what was timing out on a busy viewport — omit it for the old
  // unrestricted behavior.
  getNearbyOsm: (baseUrl: string, token: string, box: MapBoundingBox, categories?: string[], limit = 200) =>
    request<{ elements: OsmElement[]; areaTooLarge: boolean }>(
      baseUrl,
      `/osm/nearby?south=${box.south}&west=${box.west}&north=${box.north}&east=${box.east}&limit=${limit}` +
        (categories && categories.length > 0 ? `&categories=${categories.join(",")}` : ""),
      { token }
    ),

  createPoint: (baseUrl: string, token: string, point: NewPoint) =>
    request<Point>(baseUrl, "/points", { method: "POST", token, body: point }),

  createPointFromUrl: async (
    baseUrl: string,
    token: string,
    body: ImportPointFromUrl
  ): Promise<ImportPointResult> => {
    const res = await fetch(`${baseUrl}/points/from-url`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 422 && data.needsLocation) {
      return { needsLocation: true, name: data.name as string };
    }
    if (!res.ok) {
      throw new ApiError(data.error ?? `Request failed (${res.status})`);
    }
    return { needsLocation: false, point: data as Point };
  },

  updatePoint: (baseUrl: string, token: string, id: string, patch: Partial<NewPoint>) =>
    request<Point>(baseUrl, `/points/${id}`, { method: "PUT", token, body: patch }),

  deletePoint: (baseUrl: string, token: string, id: string) =>
    request<{ ok: boolean }>(baseUrl, `/points/${id}`, { method: "DELETE", token }),

  // --- JLOSME (in-app OSM editor) ---------------------------------------

  // OSM's own wiki-backed tag vocabulary (via Taginfo) — feeds TagsEditor
  // the same way this app's own point-tags definitions do, just for real
  // OSM keys/values instead.
  getOsmEditorTagDefinitions: (baseUrl: string, token: string) =>
    request<{ definitions: TagDefinition[] }>(baseUrl, "/osm-editor/tag-definitions", { token }),

  getOsmEditorElements: (baseUrl: string, token: string) =>
    request<{ elements: OsmEditorElement[] }>(baseUrl, "/osm-editor/elements", { token }),

  // Downloads everything inside a drawn boundary (or bbox) via Overpass and
  // merges it into the working set — call again with a new area to "expand
  // selection"; the server-side merge never disturbs an element already
  // being edited. Returns the full merged working set.
  downloadOsmEditorArea: (
    baseUrl: string,
    token: string,
    area: OsmEditorArea,
    target: OsmUploadTarget,
    signal?: AbortSignal
  ) =>
    request<{ elements: OsmEditorElement[]; downloadedCount: number; truncated: boolean }>(
      baseUrl,
      "/osm-editor/download",
      { method: "POST", token, body: { area, target }, signal }
    ),

  createOsmEditorElement: (
    baseUrl: string,
    token: string,
    element: { type: OsmElementType; tags?: Record<string, string>; geometry: OsmEditorGeometry }
  ) => request<OsmEditorElement>(baseUrl, "/osm-editor/elements", { method: "POST", token, body: element }),

  patchOsmEditorElement: (
    baseUrl: string,
    token: string,
    type: OsmElementType,
    id: number,
    patch: { tags?: Record<string, string>; geometry?: OsmEditorGeometry }
  ) =>
    request<OsmEditorElement>(baseUrl, `/osm-editor/elements/${type}/${id}`, {
      method: "PATCH",
      token,
      body: patch,
    }),

  deleteOsmEditorElement: (baseUrl: string, token: string, type: OsmElementType, id: number) =>
    request<{ ok: boolean; removed: boolean }>(baseUrl, `/osm-editor/elements/${type}/${id}`, {
      method: "DELETE",
      token,
    }),

  clearOsmEditorWorkingSet: (baseUrl: string, token: string) =>
    request<{ ok: boolean }>(baseUrl, "/osm-editor/elements", { method: "DELETE", token }),

  // Uploads every pending edit as one OSM changeset. `osmToken` is the
  // user's own OSM OAuth2 access token (from the OSM login button, never
  // this app's own auth token) — sent as a separate header since it
  // authenticates against OpenStreetMap's API, not this server. Uses fetch
  // directly (rather than the generic request() helper) so that header can
  // ride along, and so a 502 with OSM's own plain-text error (e.g. a 409
  // version conflict) surfaces legibly instead of being swallowed.
  uploadOsmChangeset: async (
    baseUrl: string,
    token: string,
    osmToken: string,
    body: { target: OsmUploadTarget; comment: string }
  ): Promise<OsmUploadResult> => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetch(`${baseUrl}/osm-editor/upload`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "X-OSM-Token": osmToken,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") {
        throw new ApiError("The upload is taking a while — check OpenStreetMap directly before retrying.");
      }
      throw new ApiError("Couldn't reach the server — check your connection and try again.");
    } finally {
      clearTimeout(timeout);
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new ApiError(data.error ?? `Upload failed (${res.status})`);
    }
    return data as OsmUploadResult;
  },

  getInventoryCategories: (baseUrl: string, token: string) =>
    request<{ categories: InventoryCategory[] }>(baseUrl, "/inventory/categories", { token }),

  createInventoryCategory: (baseUrl: string, token: string, name: string) =>
    request<InventoryCategory>(baseUrl, "/inventory/categories", { method: "POST", token, body: { name } }),

  deleteInventoryCategory: (baseUrl: string, token: string, id: string) =>
    request<{ ok: boolean }>(baseUrl, `/inventory/categories/${id}`, { method: "DELETE", token }),

  getInventoryItems: (baseUrl: string, token: string) =>
    request<{ items: InventoryItem[] }>(baseUrl, "/inventory/items", { token }),

  createInventoryItem: (
    baseUrl: string,
    token: string,
    item: { name: string; categoryId?: string | null; photoBase64?: string | null; photoMime?: string | null }
  ) => request<InventoryItem>(baseUrl, "/inventory/items", { method: "POST", token, body: item }),

  updateInventoryItem: (
    baseUrl: string,
    token: string,
    id: string,
    patch: { name?: string; categoryId?: string | null; photoBase64?: string | null; photoMime?: string | null }
  ) => request<InventoryItem>(baseUrl, `/inventory/items/${id}`, { method: "PUT", token, body: patch }),

  deleteInventoryItem: (baseUrl: string, token: string, id: string) =>
    request<{ ok: boolean }>(baseUrl, `/inventory/items/${id}`, { method: "DELETE", token }),

  checkOutInventoryItem: (baseUrl: string, token: string, id: string) =>
    request<InventoryItem>(baseUrl, `/inventory/items/${id}/checkout`, { method: "POST", token }),

  checkInInventoryItem: (baseUrl: string, token: string, id: string) =>
    request<InventoryItem>(baseUrl, `/inventory/items/${id}/checkin`, { method: "POST", token }),

  // The scan flow's one call — the server looks the barcode up and flips
  // checkedOut, telling the caller which way it went so the scan screen can
  // show "✅ Checked out: X" vs "↩️ Checked in: X" without a second lookup.
  scanInventoryBarcode: (baseUrl: string, token: string, barcode: string) =>
    request<{ item: InventoryItem; action: "checked-out" | "checked-in" }>(baseUrl, "/inventory/scan", {
      method: "POST",
      token,
      body: { barcode },
    }),

  getFamilyTree: (baseUrl: string, token: string) => request<FamilyTreeView>(baseUrl, "/genealogy", { token }),

  importFamilyTree: (baseUrl: string, token: string, fileBase64: string) =>
    request<FamilyTreeView>(baseUrl, "/genealogy", { method: "PUT", token, body: { fileBase64 } }),

  setFamilyTreeHelper: (baseUrl: string, token: string, email: string | null) =>
    request<FamilyTreeView>(baseUrl, "/genealogy/helper", { method: "PUT", token, body: { email } }),

  setJarvysTreeAccess: (baseUrl: string, token: string, enabled: boolean) =>
    request<FamilyTreeView>(baseUrl, "/genealogy/jarvys", { method: "PUT", token, body: { enabled } }),

  undoFamilyTreeChange: (baseUrl: string, token: string) =>
    request<FamilyTreeView>(baseUrl, "/genealogy/undo", { method: "POST", token }),

  getPersonProfile: (baseUrl: string, token: string, personId: string) =>
    request<FamilyProfile>(baseUrl, personPath(personId), { token }),

  saveProfileText: (baseUrl: string, token: string, personId: string, text: { summary?: string; story?: string }) =>
    request<FamilyProfile>(baseUrl, personPath(personId), { method: "PUT", token, body: text }),

  restoreProfileText: (baseUrl: string, token: string, personId: string) =>
    request<FamilyProfile>(baseUrl, `${personPath(personId)}/restore`, { method: "POST", token }),

  addLifeEvent: (
    baseUrl: string,
    token: string,
    personId: string,
    event: { date: string; title: string; place: string; details: string }
  ) => request<FamilyProfile>(baseUrl, `${personPath(personId)}/events`, { method: "POST", token, body: event }),

  deleteLifeEvent: (baseUrl: string, token: string, eventId: number) =>
    request<{ ok: true }>(baseUrl, `/genealogy/events/${eventId}`, { method: "DELETE", token }),

  addFamilyFile: (
    baseUrl: string,
    token: string,
    file: {
      personId: string;
      kind: ProfileFile["kind"];
      title: string;
      date: string;
      description: string;
      fileBase64: string;
      thumb: string;
    }
  ) =>
    request<FamilyProfile & { addedFileId: number }>(baseUrl, "/genealogy/files", {
      method: "POST",
      token,
      body: file,
      timeoutMs: 180_000,
    }),

  getFamilyFile: (baseUrl: string, token: string, fileId: number, page = 1) =>
    request<FamilyFile>(baseUrl, `/genealogy/files/${fileId}?page=${page}`, { token, timeoutMs: 180_000 }),

  addFamilyPage: (baseUrl: string, token: string, fileId: number, page: { fileBase64: string; thumb: string }) =>
    request<{ pages: number }>(baseUrl, `/genealogy/files/${fileId}/pages`, {
      method: "POST",
      token,
      body: page,
      timeoutMs: 180_000,
    }),

  deleteFamilyPage: (baseUrl: string, token: string, fileId: number, page: number) =>
    request<FamilyFile>(baseUrl, `/genealogy/files/${fileId}/pages/${page}`, { method: "DELETE", token, timeoutMs: 180_000 }),

  updateFamilyFile: (
    baseUrl: string,
    token: string,
    fileId: number,
    details: { kind: ProfileFile["kind"]; title: string; date: string; description: string }
  ) => request<FamilyFile>(baseUrl, `/genealogy/files/${fileId}`, { method: "PUT", token, body: details, timeoutMs: 180_000 }),

  deleteFamilyFile: (baseUrl: string, token: string, fileId: number) =>
    request<{ ok: true }>(baseUrl, `/genealogy/files/${fileId}`, { method: "DELETE", token }),

  addHighlight: (
    baseUrl: string,
    token: string,
    fileId: number,
    mark: { personId: string; page: number; x: number; y: number; w: number; h: number; note: string }
  ) =>
    request<FamilyFile>(baseUrl, `/genealogy/files/${fileId}/highlights`, {
      method: "POST",
      token,
      body: mark,
      timeoutMs: 180_000,
    }),

  deleteHighlight: (baseUrl: string, token: string, highlightId: number) =>
    request<{ ok: true }>(baseUrl, `/genealogy/highlights/${highlightId}`, { method: "DELETE", token }),

  setPersonMark: (baseUrl: string, token: string, personId: string, mark: PersonMark, on: boolean) =>
    request<FamilyProfile>(baseUrl, `${personPath(personId)}/marks`, { method: "PUT", token, body: { mark, on } }),

  // A null percent takes the rating away.
  setConfidence: (baseUrl: string, token: string, personId: string, percent: number | null, reason: string) =>
    request<FamilyProfile>(baseUrl, `${personPath(personId)}/confidence`, { method: "PUT", token, body: { percent, reason } }),

  deleteFamilyTree: (baseUrl: string, token: string) =>
    request<{ ok: boolean }>(baseUrl, "/genealogy", { method: "DELETE", token }),
};
