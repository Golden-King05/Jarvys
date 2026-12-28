// Index Romano sends the browser back here with a one-time ticket. It is taken
// out of the address at once, and used as soon as someone is signed in.
import { Platform } from "react-native";

export interface Returned {
  ticket?: string;
  error?: string;
}

function read(): Returned | null {
  if (Platform.OS !== "web" || typeof window === "undefined") return null;
  const url = new URL(window.location.href);
  const ticket = url.searchParams.get("romano") ?? undefined;
  const error = url.searchParams.get("romano_error")?.slice(0, 200) ?? undefined;
  if (!ticket && !error) return null;
  url.searchParams.delete("romano");
  url.searchParams.delete("romano_error");
  window.history.replaceState(null, "", url.toString());
  return { ticket, error };
}

let waiting = read();

export const hasReturn = () => !!waiting;

export function takeReturn(): Returned | null {
  const value = waiting;
  waiting = null;
  return value;
}
