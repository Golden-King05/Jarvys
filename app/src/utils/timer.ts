// The countdown and stopwatch live outside any screen, so they keep going
// while you look at something else.
import { useEffect, useState } from "react";
import { Platform, Vibration } from "react-native";
import { speak } from "../voice";

interface Countdown {
  endsAt: number | null;
  // Time left while paused.
  left: number | null;
  label: string;
  rang: boolean;
}

let countdown: Countdown = { endsAt: null, left: null, label: "", rang: false };
let watch: { startedAt: number | null; before: number; laps: number[] } = { startedAt: null, before: 0, laps: [] };
let alarm: ReturnType<typeof setTimeout> | null = null;
let audio: AudioContext | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());

function ring() {
  countdown = { ...countdown, endsAt: null, left: null, rang: true };
  alarm = null;
  if (audio) {
    for (let i = 0; i < 6; i++) {
      const tone = audio.createOscillator();
      const volume = audio.createGain();
      tone.frequency.value = 880;
      volume.gain.value = 0.3;
      tone.connect(volume).connect(audio.destination);
      tone.start(audio.currentTime + i * 0.5);
      tone.stop(audio.currentTime + i * 0.5 + 0.25);
    }
  }
  Vibration.vibrate(800);
  setTimeout(() => speak(countdown.label ? `Time for ${countdown.label}` : "Time's up"), 3200);
  tell();
}

function arm(ms: number) {
  if (alarm) clearTimeout(alarm);
  alarm = setTimeout(ring, ms);
}

export const timer = {
  // Browsers only allow sound that a tap started, so this is called from one.
  unlock() {
    if (Platform.OS === "web" && typeof window !== "undefined" && "AudioContext" in window) {
      audio ??= new AudioContext();
      void audio.resume();
    }
  },
  start(ms: number, label = "") {
    timer.unlock();
    countdown = { endsAt: Date.now() + ms, left: null, label, rang: false };
    arm(ms);
    tell();
  },
  pause() {
    if (!countdown.endsAt) return;
    if (alarm) clearTimeout(alarm);
    countdown = { ...countdown, endsAt: null, left: Math.max(0, countdown.endsAt - Date.now()) };
    tell();
  },
  resume() {
    if (countdown.left === null) return;
    countdown = { ...countdown, endsAt: Date.now() + countdown.left, left: null };
    arm(countdown.endsAt! - Date.now());
    tell();
  },
  clear() {
    if (alarm) clearTimeout(alarm);
    countdown = { endsAt: null, left: null, label: "", rang: false };
    tell();
  },
  watchToggle() {
    watch = watch.startedAt ? { ...watch, startedAt: null, before: watch.before + Date.now() - watch.startedAt } : { ...watch, startedAt: Date.now() };
    tell();
  },
  watchLap() {
    watch = { ...watch, laps: [watched(), ...watch.laps].slice(0, 50) };
    tell();
  },
  watchReset() {
    watch = { startedAt: null, before: 0, laps: [] };
    tell();
  },
};

const watched = () => watch.before + (watch.startedAt ? Date.now() - watch.startedAt : 0);

export function clockText(ms: number, tenths = false): string {
  const total = tenths ? Math.floor(ms / 100) / 10 : Math.ceil(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const seconds = (tenths ? s.toFixed(1) : String(Math.floor(s))).padStart(tenths ? 4 : 2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${seconds}` : `${m}:${seconds}`;
}

// The current state, redrawn a few times a second while something is running.
export function useTimer() {
  const [, redraw] = useState(0);
  const running = !!countdown.endsAt || !!watch.startedAt;
  useEffect(() => {
    const update = () => redraw((n) => n + 1);
    listeners.add(update);
    return () => void listeners.delete(update);
  }, []);
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => redraw((n) => n + 1), 200);
    return () => clearInterval(id);
  }, [running]);
  return {
    left: countdown.endsAt ? Math.max(0, countdown.endsAt - Date.now()) : countdown.left,
    running: !!countdown.endsAt,
    label: countdown.label,
    rang: countdown.rang,
    watched: watched(),
    watching: !!watch.startedAt,
    laps: watch.laps,
  };
}
