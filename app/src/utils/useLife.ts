// Loading and changing one kind of saved item, shared by the screens.
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import { useAuth } from "../AuthContext";
import { localNow } from "./when";

export interface Task {
  id: string;
  createdAt: string;
  title: string;
  list: string;
  due: string | null;
  repeat: "" | "daily" | "weekly" | "monthly" | "yearly";
  done: boolean;
  doneOn: string | null;
}
export interface Note {
  id: string;
  createdAt: string;
  title: string;
  body: string;
  pinned: boolean;
}
export interface Memory {
  id: string;
  createdAt: string;
  text: string;
}
export interface Habit {
  id: string;
  createdAt: string;
  name: string;
  days: string[];
}
export interface Expense {
  id: string;
  createdAt: string;
  amount: number;
  category: string;
  note: string;
  day: string;
}

export interface DateItem {
  id: string;
  createdAt: string;
  title: string;
  // Year 0000 means not known.
  day: string;
  yearly: boolean;
}
export interface Verse {
  id: string;
  createdAt: string;
  reference: string;
  text: string;
  step: number;
  due: string | null;
}
export interface MinistryMonth {
  id: string;
  createdAt: string;
  month: string;
  shared: boolean;
  studies: number;
  log: { day: string; minutes: number }[];
}
export interface Visit {
  id: string;
  createdAt: string;
  name: string;
  note: string;
  next: string | null;
  study: boolean;
}

// Shown at once while the fresh copy loads. Cleared when the account changes.
const cache = new Map<string, unknown[]>();
let cacheOwner = "";

export function useItems<T extends { id: string }>(kind: string) {
  const { baseUrl, token } = useAuth();
  if (cacheOwner !== (token ?? "")) {
    cache.clear();
    cacheOwner = token ?? "";
  }
  const [items, setItems] = useState<T[]>(() => (cache.get(kind) as T[]) ?? []);
  const [loading, setLoading] = useState(!cache.has(kind));
  const [error, setError] = useState("");
  const latest = useRef(items);
  latest.current = items;

  const keep = useCallback(
    (next: T[]) => {
      latest.current = next;
      cache.set(kind, next);
      setItems(next);
    },
    [kind]
  );

  const reload = useCallback(async () => {
    if (!token) return;
    try {
      const { items: fresh } = await api.lifeList<T>(baseUrl, token, kind);
      keep(fresh);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load that");
    } finally {
      setLoading(false);
    }
  }, [baseUrl, token, kind, keep]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Every change reports its own failure and then shows what is really saved.
  const run = useCallback(
    async (work: () => Promise<void>): Promise<boolean> => {
      setError("");
      try {
        await work();
        return true;
      } catch (e) {
        await reload();
        setError(e instanceof Error ? e.message : "That didn't save");
        return false;
      }
    },
    [reload]
  );

  const add = (data: object) =>
    run(async () => {
      const item = await api.lifeAdd<T>(baseUrl, token!, kind, data);
      keep([...latest.current, item]);
    });
  const quick = (text: string, list: string) =>
    run(async () => {
      const item = await api.lifeQuick<T>(baseUrl, token!, text, localNow(), list);
      keep([...latest.current, item]);
    });
  // Shown straight away, so ticking things off feels instant.
  const update = (id: string, patch: Partial<T>) =>
    run(async () => {
      keep(latest.current.map((i) => (i.id === id ? { ...i, ...patch } : i)));
      const item = await api.lifeUpdate<T>(baseUrl, token!, id, patch);
      keep(latest.current.map((i) => (i.id === id ? item : i)));
    });
  const toggle = (id: string) =>
    run(async () => {
      const item = await api.lifeToggle<T>(baseUrl, token!, id, localNow());
      keep(latest.current.map((i) => (i.id === id ? item : i)));
    });
  const remove = (id: string) =>
    run(async () => {
      keep(latest.current.filter((i) => i.id !== id));
      await api.lifeRemove(baseUrl, token!, id);
    });

  return { items, loading, error, reload, add, quick, update, toggle, remove, run };
}
