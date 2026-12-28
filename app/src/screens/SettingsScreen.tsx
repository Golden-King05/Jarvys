import React, { useEffect, useState } from "react";
import { Platform, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { api, type Provider } from "../api";
import { useAuth } from "../AuthContext";
import ConfirmAction from "../components/ConfirmAction";
import { Card, Chips, kit, Loading, Screen } from "../components/kit";
import { Button, Field, ui } from "../components/ui";
import HomeAI from "../components/HomeAI";
import RomanoSettings from "../components/RomanoSettings";
import { saveToDevice } from "../utils/files";
import { today } from "../utils/when";
import { fonts } from "../theme";

// A site added to the iOS home screen runs full-screen with no address bar
// or pull-to-refresh, and Safari can keep serving an old cached page there
// well after a new version has actually deployed — this gives it a manual
// way out. A plain reload() can still be served from cache, so this
// appends a fresh query param first: to the browser that's a different URL
// it's never cached, forcing a real network fetch of the current
// index.html (and, since it references content-hashed bundle filenames,
// whatever JS that new index.html actually points to).
function refreshApp() {
  if (Platform.OS !== "web") return;
  const url = new URL(window.location.href);
  url.searchParams.set("_refresh", Date.now().toString());
  window.location.replace(url.toString());
}

export default function SettingsScreen({ onChatCleared }: { onChatCleared: () => void }) {
  const { baseUrl, token, logout, changePassword: saveNewPassword } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [assistantName, setAssistantName] = useState("");
  const [instructions, setInstructions] = useState("");
  const [preferredProvider, setPreferredProvider] = useState<Provider>("groq");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordChanged, setPasswordChanged] = useState(false);
  const [city, setCity] = useState("");
  // Whether Bible questions are answered as Jehovah's Witnesses understand them.
  const [witness, setWitness] = useState(false);
  const [dataNote, setDataNote] = useState("");

  async function download() {
    if (!token) return;
    setDataNote("Getting it ready…");
    try {
      const data = await api.getBackup(baseUrl, token);
      const bytes = new TextEncoder().encode(JSON.stringify(data, null, 2));
      const saved = await saveToDevice({ name: `jarvys-copy-${today()}.json`, mime: "application/json", bytes });
      setDataNote(saved ? "Saved." : "Tap the button once more to save it.");
    } catch (e) {
      setDataNote(e instanceof Error ? e.message : "Couldn't make the copy");
    }
  }

  async function clearChat() {
    if (!token) return;
    try {
      await api.clearMessages(baseUrl, token);
      setDataNote("Chat cleared.");
      onChatCleared();
    } catch (e) {
      setDataNote(e instanceof Error ? e.message : "Couldn't clear the chat");
    }
  }

  useEffect(() => {
    if (!token) return;
    api
      .getSettings(baseUrl, token)
      .then((s) => {
        setAssistantName(s.assistantName);
        setInstructions(s.instructions);
        setPreferredProvider(s.preferredProvider);
        setCity(String(s.preferences.city ?? ""));
        if (typeof s.preferences.jw === "boolean") setWitness(s.preferences.jw);
        // Unset follows whether Index Romano is connected.
        else void api.romanoStatus(baseUrl, token).then((r) => setWitness(r.connected)).catch(() => {});
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load settings"))
      .finally(() => setLoading(false));
  }, [baseUrl, token]);

  // Saved as soon as it's tapped, like the other switches.
  async function toggleWitness() {
    if (!token) return;
    const next = !witness;
    setWitness(next);
    try {
      const { preferences } = await api.getSettings(baseUrl, token);
      await api.updateSettings(baseUrl, token, { preferences: { ...preferences, jw: next } });
    } catch (e) {
      setWitness(!next);
      setError(e instanceof Error ? e.message : "Failed to save settings");
    }
  }

  async function save() {
    if (!token) return;
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const { preferences } = await api.getSettings(baseUrl, token);
      await api.updateSettings(baseUrl, token, { assistantName, instructions, preferredProvider, preferences: { ...preferences, city: city.trim() } });
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save settings");
    } finally {
      setSaving(false);
    }
  }

  async function changePassword() {
    if (!token) return;
    setChangingPassword(true);
    setPasswordError(null);
    setPasswordChanged(false);
    try {
      await saveNewPassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setPasswordChanged(true);
    } catch (e) {
      setPasswordError(e instanceof Error ? e.message : "Failed to change password");
    } finally {
      setChangingPassword(false);
    }
  }

  if (loading) {
    return (
      <Screen title="Settings">
        <Loading />
      </Screen>
    );
  }

  return (
    <Screen title="Settings">
      <Card title="Your assistant">
        <Text style={styles.label}>Name</Text>
        <Field value={assistantName} onChangeText={setAssistantName} accessibilityLabel="Assistant name" />
        <Text style={styles.label}>How should it talk to you?</Text>
        <Field value={instructions} onChangeText={setInstructions} multiline placeholder="e.g. Be brief. Call me by my first name." accessibilityLabel="Instructions" />
        <Text style={styles.label}>Town for weather</Text>
        <Field value={city} onChangeText={setCity} placeholder="Town, State" accessibilityLabel="Town for weather" />

        <TouchableOpacity style={[kit.row, { marginTop: 8 }]} onPress={toggleWitness} accessibilityRole="checkbox" aria-checked={witness} accessibilityLabel="Answer as one of Jehovah's Witnesses">
          <Ionicons name={witness ? "checkbox" : "square-outline"} size={22} color="#000" />
          <Text style={[kit.text, kit.grow]}>I’m one of Jehovah’s Witnesses: answer Bible questions that way</Text>
        </TouchableOpacity>

        <Text style={styles.label}>Which AI answers</Text>
        <Chips
          options={["groq", "gemini"] as const}
          value={preferredProvider as "groq" | "gemini"}
          labels={{ groq: "Groq", gemini: "Gemini" }}
          onPick={setPreferredProvider}
        />
        <Text style={[ui.muted, { marginBottom: 12 }]}>
          {preferredProvider === "local"
            ? "Chat is using your own AI (below)."
            : "Groq is quick; Gemini is larger and usually better. The other one steps in if your choice is down."}
        </Text>
        <Button label={saving ? "Saving…" : "Save"} onPress={save} disabled={saving} />
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {saved ? <Text style={styles.saved}>Saved and synced to your account.</Text> : null}
      </Card>

      <RomanoSettings />
      <HomeAI
        inUse={preferredProvider === "local"}
        onUse={async (use) => {
          const next: Provider = use ? "local" : "groq";
          await api.updateSettings(baseUrl, token!, { preferredProvider: next });
          setPreferredProvider(next);
        }}
      />

      <Card title="Password">
        <Text style={ui.muted}>Change it here while you’re signed in, then use the new one on your other devices.</Text>
        <Text style={styles.label}>Current password</Text>
        <Field value={currentPassword} onChangeText={setCurrentPassword} secureTextEntry accessibilityLabel="Current password" />
        <Text style={styles.label}>New password</Text>
        <Field value={newPassword} onChangeText={setNewPassword} placeholder="At least 8 characters" secureTextEntry accessibilityLabel="New password" />
        {passwordError ? <Text style={styles.error}>{passwordError}</Text> : null}
        {passwordChanged ? <Text style={styles.saved}>Password changed.</Text> : null}
        <View style={kit.buttons}>
          <Button
            quiet
            label={changingPassword ? "Changing…" : "Change password"}
            onPress={changePassword}
            disabled={changingPassword || !currentPassword || !newPassword}
          />
        </View>
      </Card>

      <Card title="Your data">
        <Text style={ui.muted}>Download a copy of your reminders, notes, trackers and chat to keep somewhere safe.</Text>
        <View style={kit.buttons}>
          <Button quiet label="Download a copy" onPress={download} />
        </View>
        {dataNote ? <Text style={[ui.muted, { marginTop: 8 }]}>{dataNote}</Text> : null}
        <View style={{ marginTop: 12 }}>
          <ConfirmAction
            label="Clear the chat"
            warning="Delete the whole conversation, and the files attached to it? Reminders and notes stay. This can’t be undone."
            action="Clear it"
            onConfirm={clearChat}
          />
        </View>
      </Card>

      <Card title="This app">
        {Platform.OS === "web" ? (
          <>
            <Text style={ui.muted}>If Jarvys on your home screen looks out of date, refresh it here.</Text>
            <View style={kit.buttons}>
              <Button quiet label="Refresh app" onPress={refreshApp} />
            </View>
          </>
        ) : null}
        <View style={kit.buttons}>
          <TouchableOpacity onPress={logout} hitSlop={8} accessibilityRole="button">
            <Text style={ui.danger}>Log out</Text>
          </TouchableOpacity>
        </View>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  label: { fontFamily: fonts.medium, fontSize: 13, color: "#444", marginTop: 12, marginBottom: 4 },
  error: { fontFamily: fonts.regular, color: "#c0392b", marginTop: 10 },
  saved: { fontFamily: fonts.regular, color: "#27ae60", marginTop: 10 },
});
