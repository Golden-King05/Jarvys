// The home town, kept with the assistant's settings so every device knows it.
import { useEffect, useState } from "react";
import { api } from "../api";
import { useAuth } from "../AuthContext";

export function useCity() {
  const { baseUrl, token } = useAuth();
  const [city, setValue] = useState("");

  useEffect(() => {
    if (!token) return;
    api
      .getSettings(baseUrl, token)
      .then((s) => setValue(String(s.preferences.city ?? "")))
      .catch(() => {});
  }, [baseUrl, token]);

  async function setCity(next: string) {
    if (!token) return;
    const current = await api.getSettings(baseUrl, token);
    await api.updateSettings(baseUrl, token, { preferences: { ...current.preferences, city: next } });
    setValue(next);
  }

  return { city, setCity };
}
