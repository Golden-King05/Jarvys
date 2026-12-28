// QR codes, passwords and word counts. All made on this device.
import React, { useMemo, useState } from "react";
import { Platform, Text, TouchableOpacity, View } from "react-native";
import Svg, { Path, Rect } from "react-native-svg";
import qrcode from "qrcode-generator";
import { getRandomBytes } from "expo-crypto";
import { saveToDevice } from "../../utils/files";
import { countText, makePassword } from "../../utils/text";
import { Card, Chips, kit } from "../kit";
import { Button, Field, ui } from "../ui";

// Lets names and passwords with accents or emoji survive.
qrcode.stringToBytes = (text: string) => Array.from(new TextEncoder().encode(text));

const escapeWifi = (text: string) => text.replace(/[\\;,:"]/g, "\\$&");

function matrixOf(text: string): boolean[][] | null {
  try {
    const code = qrcode(0, "M");
    code.addData(text, "Byte");
    code.make();
    const size = code.getModuleCount();
    return Array.from({ length: size }, (_, r) => Array.from({ length: size }, (_, c) => code.isDark(r, c)));
  } catch {
    return null; // too long to fit
  }
}

async function savePng(matrix: boolean[][]): Promise<boolean> {
  const cell = 12;
  const edge = 4 * cell;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = matrix.length * cell + edge * 2;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#000";
  matrix.forEach((row, r) => row.forEach((dark, c) => dark && context.fillRect(edge + c * cell, edge + r * cell, cell, cell)));
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  return blob ? saveToDevice({ name: "qr-code.png", mime: "image/png", blob }) : false;
}

export function QrTool() {
  const [kind, setKind] = useState<"text" | "wifi">("text");
  const [text, setText] = useState("");
  const [network, setNetwork] = useState("");
  const [password, setPassword] = useState("");
  const [note, setNote] = useState("");
  const content = kind === "text" ? text.trim() : network.trim() ? `WIFI:T:${password ? "WPA" : "nopass"};S:${escapeWifi(network.trim())};P:${escapeWifi(password)};;` : "";
  const matrix = useMemo(() => (content ? matrixOf(content) : null), [content]);
  const path = matrix?.flatMap((row, r) => row.map((dark, c) => (dark ? `M${c} ${r}h1v1h-1z` : ""))).join("");

  return (
    <View>
      <Chips options={["text", "wifi"] as const} value={kind} onPick={setKind} labels={{ text: "Link or text", wifi: "Wi-Fi" }} />
      <Card>
        {kind === "text" ? (
          <Field value={text} onChangeText={setText} placeholder="A web address or any text" multiline style={{ minHeight: 70 }} />
        ) : (
          <View style={{ gap: 8 }}>
            <Field value={network} onChangeText={setNetwork} placeholder="Network name" autoCapitalize="none" autoCorrect={false} />
            <Field value={password} onChangeText={setPassword} placeholder="Wi-Fi password" autoCapitalize="none" autoCorrect={false} />
            <Text style={ui.muted}>Guests point their camera at the code to join. It never leaves this device.</Text>
          </View>
        )}
        {content && !matrix ? <Text style={ui.error}>That’s too long for one code.</Text> : null}
        {matrix ? (
          <View style={{ alignItems: "center", marginTop: 12, gap: 12 }}>
            <Svg width={240} height={240} viewBox={`-4 -4 ${matrix.length + 8} ${matrix.length + 8}`} accessibilityLabel="QR code">
              <Rect x={-4} y={-4} width={matrix.length + 8} height={matrix.length + 8} fill="#fff" />
              <Path d={path!} fill="#000" />
            </Svg>
            {Platform.OS === "web" ? <Button label="Save picture" onPress={async () => setNote((await savePng(matrix)) ? "" : "Tap once more to save.")} /> : null}
            {note ? <Text style={ui.muted}>{note}</Text> : null}
          </View>
        ) : null}
      </Card>
    </View>
  );
}

const LENGTHS = ["12", "16", "20", "32"] as const;
const KINDS = ["mixed", "letters", "numbers"] as const;

export function PasswordTool() {
  const [length, setLength] = useState<(typeof LENGTHS)[number]>("16");
  const [kind, setKind] = useState<(typeof KINDS)[number]>("mixed");
  const [value, setValue] = useState(() => makePassword(16, "mixed", getRandomBytes));
  const [copied, setCopied] = useState(false);

  const fresh = (l = length, k = kind) => {
    setValue(makePassword(Number(l), k, getRandomBytes));
    setCopied(false);
  };

  return (
    <Card>
      <Text style={ui.muted}>Length</Text>
      <Chips
        options={LENGTHS}
        value={length}
        onPick={(l) => {
          setLength(l);
          fresh(l);
        }}
      />
      <Chips
        options={KINDS}
        value={kind}
        labels={{ mixed: "Letters, numbers, symbols", letters: "Letters and numbers", numbers: "Numbers only" }}
        onPick={(k) => {
          setKind(k);
          fresh(length, k);
        }}
      />
      <Text selectable style={[kit.strong, { fontSize: 20, textAlign: "center", marginVertical: 12 }]}>
        {value}
      </Text>
      <View style={[kit.buttons, { justifyContent: "center", marginTop: 0 }]}>
        <Button
          label={copied ? "Copied" : "Copy"}
          onPress={async () => {
            if (Platform.OS !== "web") return;
            await navigator.clipboard.writeText(value).then(() => setCopied(true), () => {});
          }}
        />
        <Button quiet label="Another" onPress={() => fresh()} />
      </View>
      <Text style={[ui.muted, { marginTop: 10, textAlign: "center" }]}>Made on this device and not saved anywhere. Keep it in a password manager.</Text>
    </Card>
  );
}

export function WordTool() {
  const [text, setText] = useState("");
  const count = countText(text);
  return (
    <View style={{ gap: 8 }}>
      <Field value={text} onChangeText={setText} placeholder="Paste or type your text" multiline style={{ minHeight: 180 }} />
      <Card>
        <Text style={kit.strong}>
          {count.words} word{count.words === 1 ? "" : "s"} · {count.characters} characters · {count.sentences} sentence{count.sentences === 1 ? "" : "s"}
        </Text>
        <Text style={ui.muted}>
          About {count.speaking} to say aloud, {count.reading} to read silently.
        </Text>
      </Card>
      {text ? (
        <TouchableOpacity onPress={() => setText("")} style={{ alignSelf: "flex-start" }}>
          <Text style={ui.link}>Clear</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}
