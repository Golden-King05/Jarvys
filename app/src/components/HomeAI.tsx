// Settings for running chat on your own AI: set up the bridge on your
// computer, see that it's connected, and choose when to use it.
import React, { useCallback, useEffect, useState } from "react";
import { Linking, Platform, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { api, type HomeStatus } from "../api";
import { useAuth } from "../AuthContext";
import { fonts } from "../theme";
import { saveToDevice } from "../utils/files";
import { Card, Chip, kit } from "./kit";
import ConfirmAction from "./ConfirmAction";
import { Button, ui } from "./ui";

const BRIDGE_FILE = "jarvys-bridge.mjs";

function Step({ done, onToggle, children }: { done: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <View style={styles.step}>
      <TouchableOpacity onPress={onToggle} hitSlop={8} accessibilityRole="checkbox" accessibilityState={{ checked: done }}>
        <Ionicons name={done ? "checkbox" : "square-outline"} size={22} color={done ? "#27ae60" : "#999"} />
      </TouchableOpacity>
      <View style={[kit.grow, { gap: 6 }]}>{children}</View>
    </View>
  );
}

const Site = ({ url, label }: { url: string; label: string }) => (
  <Text style={ui.link} onPress={() => void Linking.openURL(url)}>
    {label}
  </Text>
);

export default function HomeAI({ inUse, onUse }: { inUse: boolean; onUse: (use: boolean) => Promise<void> }) {
  const { baseUrl, token } = useAuth();
  const [status, setStatus] = useState<HomeStatus | null>(null);
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<number[]>([]);
  const [code, setCode] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      setStatus(await api.homeStatus(baseUrl, token));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t check on your AI");
    }
  }, [baseUrl, token]);

  useEffect(() => void load(), [load]);
  // Watch for it to connect while setting up.
  const waiting = !!status?.paired && !status.online;
  useEffect(() => {
    if (!waiting && !open) return;
    const id = setInterval(load, 5000);
    return () => clearInterval(id);
  }, [waiting, open, load]);

  async function attempt(work: () => Promise<unknown>) {
    setError("");
    setNote("");
    setBusy(true);
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn’t work");
    } finally {
      setBusy(false);
    }
  }

  const toggle = (n: number) => setDone((d) => (d.includes(n) ? d.filter((x) => x !== n) : [...d, n]));
  const command = `node ${BRIDGE_FILE} --code ${code}`;

  const download = () =>
    attempt(async () => {
      if (Platform.OS !== "web") return setNote("Open Jarvys in a web browser on your computer to download it.");
      const res = await fetch(`${window.location.pathname.replace(/[^/]*$/, "")}${BRIDGE_FILE}`);
      if (!res.ok) throw new Error("Couldn’t download it. Try again in a moment.");
      await saveToDevice({ name: BRIDGE_FILE, mime: "text/javascript", bytes: new Uint8Array(await res.arrayBuffer()) });
      setDone((d) => [...new Set([...d, 3])]);
    });

  const makeCode = () =>
    attempt(async () => {
      setCode((await api.homeCode(baseUrl, token!)).code);
      await load();
    });

  const copy = () =>
    attempt(async () => {
      if (Platform.OS !== "web") return;
      await navigator.clipboard.writeText(command);
      setNote("Copied.");
    });

  if (!status) return error ? <Text style={ui.error}>{error}</Text> : null;

  const state = status.online ? "Connected" : status.paired ? "Not connected right now" : "Not set up";
  const model = status.model || status.models[0];

  return (
    <Card title="Your own AI">
      <Text style={ui.muted}>
        Run an AI on your own computer and Jarvys can use it for chat. What you type then stays away from the big AI companies (it still passes through the Jarvys server). Voice typing still uses Groq.
      </Text>
      <View style={[kit.row, { paddingBottom: 4 }]}>
        <View style={[styles.dot, { backgroundColor: status.online ? "#27ae60" : status.paired ? "#e67e22" : "#ccc" }]} />
        <Text style={[kit.strong, kit.grow]}>
          {state}
          {status.online && model ? ` · ${model}` : ""}
        </Text>
        <TouchableOpacity onPress={() => setOpen(!open)} hitSlop={8}>
          <Text style={ui.link}>{open ? "Hide steps" : status.paired ? "Setup steps" : "Set it up"}</Text>
        </TouchableOpacity>
      </View>

      {open ? (
        <View style={{ marginBottom: 8 }}>
          <Step done={done.includes(1)} onToggle={() => toggle(1)}>
            <Text style={kit.text}>
              On your computer, install <Site url="https://ollama.com/download" label="Ollama" /> (or LM Studio, and turn its server on). With Ollama, get a model by typing this in a terminal:
            </Text>
            <Text selectable style={styles.code}>
              ollama pull llama3.1
            </Text>
          </Step>
          <Step done={done.includes(2)} onToggle={() => toggle(2)}>
            <Text style={kit.text}>
              Install <Site url="https://nodejs.org" label="Node.js" /> (the ordinary “LTS” one).
            </Text>
          </Step>
          <Step done={done.includes(3)} onToggle={() => toggle(3)}>
            <Text style={kit.text}>On that computer, download the bridge into your Downloads folder.</Text>
            <Button quiet label="Download the bridge" onPress={download} />
          </Step>
          <Step done={done.includes(4) || !!code} onToggle={() => toggle(4)}>
            <Text style={kit.text}>Make your connection code. It’s a password for your bridge, so don’t share it.</Text>
            {code ? (
              <>
                <Text selectable style={styles.code}>
                  {command}
                </Text>
                <Button label="Copy the command" onPress={copy} />
                <Text style={ui.muted}>It’s only shown this once. The bridge remembers it.</Text>
              </>
            ) : status.paired ? (
              <ConfirmAction label="Make a new code" warning="Your bridge will stop working until you give it the new code." action="Make a new one" onConfirm={makeCode} />
            ) : (
              <Button label="Make my code" onPress={makeCode} disabled={busy} />
            )}
          </Step>
          <Step done={done.includes(5) || status.online} onToggle={() => toggle(5)}>
            <Text style={kit.text}>In a terminal, go to Downloads (type “cd Downloads”), paste the command, and press Enter. Leave that window open.</Text>
          </Step>
        </View>
      ) : null}

      {status.paired ? (
        <>
          {status.models.length > 1 ? (
            <>
              <Text style={[ui.muted, { marginBottom: 6 }]}>Model</Text>
              <View style={kit.chips}>
                {status.models.map((m) => (
                  <Chip key={m} label={m} on={m === model} onPress={() => attempt(async () => setStatus(await api.homeSettings(baseUrl, token!, { model: m })))} />
                ))}
              </View>
            </>
          ) : null}
          <View style={[kit.buttons, { marginTop: 4 }]}>
            {inUse ? (
              <Button quiet label="Stop using it for chat" onPress={() => attempt(() => onUse(false))} />
            ) : (
              <Button label="Use it for chat" onPress={() => attempt(() => onUse(true))} />
            )}
            <Button
              quiet
              label={busy ? "Working…" : "Try it"}
              disabled={busy}
              onPress={() =>
                attempt(async () => {
                  const r = await api.homeTest(baseUrl, token!);
                  setNote(`It said: “${r.reply}” (${r.seconds}s)`);
                })
              }
            />
          </View>
          {inUse ? <Text style={[ui.muted, { marginTop: 8 }]}>Chat is using your AI.</Text> : null}
          <TouchableOpacity
            style={kit.row}
            onPress={() => attempt(async () => setStatus(await api.homeSettings(baseUrl, token!, { cloudFallback: !status.cloudFallback })))}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: status.cloudFallback }}
          >
            <Ionicons name={status.cloudFallback ? "checkbox" : "square-outline"} size={22} color="#000" />
            <Text style={[kit.text, kit.grow]}>If my computer is off, answer with Groq or Gemini instead</Text>
          </TouchableOpacity>
          <ConfirmAction
            label="Disconnect my AI"
            warning="Forget this connection? Chat goes back to Groq, and the bridge stops working."
            action="Disconnect"
            onConfirm={() =>
              attempt(async () => {
                await api.homeRemove(baseUrl, token!);
                setCode("");
                setDone([]);
                await onUse(false);
                await load();
              })
            }
          />
        </>
      ) : null}
      {note ? <Text style={[kit.text, { marginTop: 8 }]}>{note}</Text> : null}
      {error ? <Text style={[ui.error, { marginTop: 8 }]}>{error}</Text> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  step: { flexDirection: "row", gap: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: "#f2f2f2" },
  code: { fontFamily: Platform.OS === "web" ? "monospace" : fonts.regular, fontSize: 13, backgroundColor: "#f5f5f5", padding: 8, borderRadius: 6 },
  dot: { width: 10, height: 10, borderRadius: 5 },
});
