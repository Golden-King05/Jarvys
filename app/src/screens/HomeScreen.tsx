import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import {
  AudioModule,
  RecordingPresets,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import { Ionicons } from "@expo/vector-icons";
import { api, type AppCommand, type ChatFile, type LayerCommand, type MapData, type Provider } from "../api";
import { useAuth } from "../AuthContext";
import { readRecordingAsBase64, speak, stopSpeaking } from "../voice";
import { fonts } from "../theme";
import RingChart from "../components/RingChart";
import InlineMapCard from "../components/InlineMapCard";
import ApiUsedBadge from "../components/ApiUsedBadge";
import FileChip from "../components/FileChip";
import MessageActions from "../components/MessageActions";
import { Chip } from "../components/kit";
import { Button } from "../components/ui";
import { useItems, type Task } from "../utils/useLife";
import { timer } from "../utils/timer";
import { today } from "../utils/when";
import { pickFiles, sizeLabel, type PickedFile } from "../utils/files";

const MAX_ATTACHED = 5;

interface Message {
  from: "you" | "assistant" | "system";
  text: string;
  mapData?: MapData | null;
  toolsUsed?: string[];
  toolsFailed?: string[];
  files?: ChatFile[];
  // Chosen but not yet uploaded, kept so a failed send can be retried.
  picked?: PickedFile[];
  // Earlier files this message was asked about.
  about?: ChatFile[];
}

interface UsageState {
  promptTokens: number;
  contextWindow: number;
}

interface RateLimitState {
  limitRequests: number;
  remainingRequests: number;
}

interface PendingThinking {
  originalMessage: string;
  reason: string;
}

// Matches the server's COMPRESSION_THRESHOLD_RATIO (server/src/llm.ts) — kept
// here only to estimate "messages until compression" for display, not to
// decide anything.
const COMPRESSION_THRESHOLD_RATIO = 0.75;

// The system prompt asks the model to avoid markdown, but it doesn't always
// comply — render **bold** spans properly instead of showing literal
// asterisks when it slips through. Web addresses can be tapped.
function renderFormattedText(text: string) {
  return text.split(/(\*\*[^*]+\*\*|https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]'])/g).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <Text key={i} style={styles.bold}>
          {part.slice(2, -2)}
        </Text>
      );
    }
    if (/^https?:\/\//.test(part)) {
      return (
        <Text key={i} style={styles.link} accessibilityRole="link" onPress={() => void Linking.openURL(part)}>
          {part}
        </Text>
      );
    }
    return part;
  });
}

// One tap to have the last answer put differently.
const FOLLOW_UPS = [
  { label: "Shorter", send: "Say that again, shorter." },
  { label: "Explain more", send: "Explain that in more detail." },
  { label: "Simpler", send: "Explain that in simpler words." },
];

const SUGGESTIONS = [
  { label: "What’s my day look like?", send: true },
  { label: "Remind me to ", send: false },
  { label: "Add milk to my shopping list", send: false },
  { label: "I spent $", send: false },
  { label: "Note: ", send: false, name: "Take a note" },
  { label: "Set a timer for ", send: false },
];

interface HomeScreenProps {
  visible: boolean;
  onOpenToday: () => void;
  onMapData: (data: MapData) => void;
  verifySignal?: number;
  onLayerCommand?: (cmd: LayerCommand) => void;
  onAppCommand: (cmd: AppCommand) => void;
}

export default function HomeScreen({ visible, onOpenToday, onMapData, verifySignal, onLayerCommand, onAppCommand }: HomeScreenProps) {
  const { baseUrl, token, serverStatus } = useAuth();
  const tasks = useItems<Task>("task");
  const dueCount = tasks.items.filter((t) => !t.done && t.due && t.due.slice(0, 10) <= today()).length;
  const inputRef = useRef<TextInput>(null);
  const [input, setInput] = useState("");
  const [attached, setAttached] = useState<PickedFile[]>([]);
  // The last files sent, which follow-up messages are about until closed.
  const [pinned, setPinned] = useState<ChatFile[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Index of the most recent "you" message whose reply failed — lets that
  // one message offer a retry without the user retyping it. Only the latest
  // failure is tracked; sending (or retrying into) anything new clears it.
  const [failedMessageIndex, setFailedMessageIndex] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [muted, setMuted] = useState(false);
  const [usage, setUsage] = useState<UsageState | null>(null);
  const [rateLimit, setRateLimit] = useState<RateLimitState | null>(null);
  const [rateLimitProvider, setRateLimitProvider] = useState<Provider | null>(null);
  const [promptTokenHistory, setPromptTokenHistory] = useState<number[]>([]);
  const [pendingThinking, setPendingThinking] = useState<PendingThinking | null>(null);
  const [resolvingThinking, setResolvingThinking] = useState(false);
  const [lastProvider, setLastProvider] = useState<Provider | null>(null);
  const [showStats, setShowStats] = useState(false);
  const [dismissedLowBalance, setDismissedLowBalance] = useState(false);
  const [thinking, setThinking] = useState(false);
  const wasLowBalance = useRef(false);
  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(audioRecorder);
  const scrollViewRef = useRef<ScrollView>(null);

  // Load the account's saved conversation on open, so it survives a refresh
  // or picks up where another device left off.
  useEffect(() => {
    if (!token) return;
    api
      .getMessages(baseUrl, token)
      .then(({ messages: stored }) => {
        setMessages(
          stored.map((m) => ({
            from: m.role === "user" ? "you" : "assistant",
            text: m.content,
            mapData: m.mapData,
            toolsUsed: m.toolsUsed,
            toolsFailed: m.toolsFailed,
            files: m.attachments,
          }))
        );
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load conversation"))
      .finally(() => setLoadingHistory(false));
  }, [baseUrl, token]);

  // Sends `text` to the assistant and applies whatever comes back — a normal
  // reply, or a request to think harder first (handled by the caller).
  async function requestReply(
    text: string,
    files: { fileIds?: string[]; contextFileIds?: string[] } = {},
    forceReasoningEffort?: "default" | "none"
  ) {
    if (!token) return;
    const result = await api.chat(baseUrl, token, text, forceReasoningEffort, files);

    if (result.thinkingRequest) {
      setPendingThinking({ originalMessage: text, reason: result.thinkingRequest.reason });
      return;
    }

    const switched = !!result.provider && lastProvider !== null && result.provider !== lastProvider;
    // Say so when their own AI was skipped, or couldn't do all of it.
    const aboutHome = !!result.providerNote && (result.provider === "local" || result.providerNote.includes("cloud"));
    if (switched || aboutHome) {
      const fallback = result.provider === "gemini" ? "Switched to Gemini for this reply." : result.provider === "local" ? "Using your own AI." : "Back to Groq.";
      setMessages((prev) => [...prev, { from: "system", text: result.providerNote ?? fallback }]);
    }
    if (result.provider) setLastProvider(result.provider);
    if (result.mapData) onMapData(result.mapData);
    if (result.layerCommand) onLayerCommand?.(result.layerCommand);
    if (result.appCommand) onAppCommand(result.appCommand);

    setMessages((prev) => [
      ...prev,
      {
        from: "assistant",
        text: result.reply!,
        mapData: result.mapData,
        toolsUsed: result.toolsUsed,
        toolsFailed: result.toolsFailed,
        files: result.attachments,
      },
    ]);
    if (!muted) speak(result.reply!);

    if (result.usage) {
      setUsage({ promptTokens: result.usage.promptTokens, contextWindow: result.usage.contextWindow });
      setPromptTokenHistory((prev) =>
        result.compressed ? [result.usage!.promptTokens] : [...prev, result.usage!.promptTokens]
      );
    }
    if (result.rateLimit) {
      setRateLimit(result.rateLimit);
      setRateLimitProvider(result.provider);
    }
    if (result.compressed) {
      setMessages((prev) => [
        ...prev,
        {
          from: "system",
          text: `Context was getting long — trimmed ${result.droppedMessages} older message(s) to make room.`,
        },
      ]);
    }
  }

  // Uploads whatever is waiting on the message at `index`, then asks for a reply.
  async function deliver(index: number, message: Message) {
    if (!token) return;
    setError(null);
    setFailedMessageIndex(null);
    setThinking(true);
    try {
      let files = message.files ?? [];
      if (message.picked?.length) {
        const uploaded: ChatFile[] = [];
        // One at a time, so a phone on a slow connection copes.
        for (const f of message.picked) uploaded.push(await api.uploadFile(baseUrl, token, f.name, f.base64));
        files = uploaded;
        setMessages((prev) => prev.map((m, i) => (i === index ? { ...m, picked: undefined, files } : m)));
      }
      if (files.length) setPinned(files);
      await requestReply(message.text, files.length ? { fileIds: files.map((f) => f.id) } : { contextFileIds: message.about?.map((f) => f.id) });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to send message");
      setFailedMessageIndex(index);
    } finally {
      setThinking(false);
    }
  }

  async function sendMessage(text: string, picked: PickedFile[] = []) {
    if ((!text.trim() && !picked.length) || !token) return;
    setPendingThinking(null);
    const index = messages.length; // where the new "you" message will land
    const message: Message = {
      from: "you",
      text,
      picked: picked.length ? picked : undefined,
      about: picked.length || !pinned.length ? undefined : pinned,
    };
    setMessages((prev) => [...prev, message]);
    await deliver(index, message);
  }

  // Re-sends an already-shown "you" message without adding a duplicate —
  // the message is already in the list, only the failed attempt to answer
  // it needs retrying.
  async function retryMessage(index: number) {
    const message = messages[index];
    if (message) await deliver(index, message);
  }

  async function attach() {
    setError(null);
    try {
      const picked = await pickFiles(true);
      if (attached.length + picked.length > MAX_ATTACHED) setError(`Up to ${MAX_ATTACHED} files at a time.`);
      setAttached((prev) => [...prev, ...picked].slice(0, MAX_ATTACHED));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't open that file");
    }
  }

  // Lets the Map screen's "Verify Map" button trigger the same request a
  // typed or spoken "verify the map" would — it's just a counter that ticks
  // up, so every press (even a repeat) reliably fires this effect.
  useEffect(() => {
    if (verifySignal) sendMessage("Verify the map");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [verifySignal]);

  async function resolveThinking(choice: "default" | "none") {
    if (!pendingThinking) return;
    setError(null);
    setResolvingThinking(true);
    const { originalMessage } = pendingThinking;
    setPendingThinking(null);
    try {
      await requestReply(originalMessage, {}, choice);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to send message");
    } finally {
      setResolvingThinking(false);
    }
  }

  async function send() {
    // So a timer asked for in this message can sound.
    timer.unlock();
    // One message at a time: a second send would land on the same spot.
    if ((!input.trim() && !attached.length) || thinking) return;
    const text = input.trim();
    const files = attached;
    setInput("");
    setAttached([]);
    await sendMessage(text, files);
  }

  async function toggleRecording() {
    setError(null);
    if (recorderState.isRecording) {
      setBusy(true);
      try {
        await audioRecorder.stop();
        const uri = audioRecorder.uri;
        if (!uri) throw new Error("Recording produced no audio file");
        const { base64, mimeType } = await readRecordingAsBase64(uri);
        if (!token) return;
        const { text } = await api.transcribe(baseUrl, token, base64, mimeType);
        await sendMessage(text);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Voice input failed");
      } finally {
        setBusy(false);
      }
    } else {
      try {
        // Check the current status first — iOS only ever shows its native
        // permission dialog once per install. Calling requestRecordingPermissionsAsync
        // again after that (canAskAgain: false) silently returns the same
        // denied result with no dialog, which is why tapping Talk repeatedly
        // looked like nothing was happening. The only way to actually fix it
        // from there is the Settings app, so send the user there directly.
        let permission = await AudioModule.getRecordingPermissionsAsync();
        if (!permission.granted) {
          permission = await AudioModule.requestRecordingPermissionsAsync();
        }
        if (!permission.granted) {
          if (!permission.canAskAgain && Platform.OS !== "web") {
            Linking.openSettings();
            throw new Error("Microphone access is off for Jarvys — enable it in Settings, then tap Talk again.");
          }
          throw new Error("Microphone permission is required to talk to the assistant.");
        }
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await audioRecorder.prepareToRecordAsync();
        audioRecorder.record();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not start recording");
      }
    }
  }

  function toggleMuted() {
    if (!muted) stopSpeaking();
    setMuted((m) => !m);
  }

  // Only worth offering on an answer with something to it.
  const latest = messages[messages.length - 1];
  const followUps = latest?.from === "assistant" && latest.text.length > 160 && !latest.files?.length;

  const usagePercent = usage ? Math.min(100, (usage.promptTokens / usage.contextWindow) * 100) : 0;
  const barColor = usagePercent > 90 ? "#c0392b" : usagePercent > 70 ? "#e67e22" : "#27ae60";

  let messagesLeftLabel = "";
  if (usage && promptTokenHistory.length >= 2) {
    const first = promptTokenHistory[0];
    const last = promptTokenHistory[promptTokenHistory.length - 1];
    const avgGrowthPerMessage = (last - first) / (promptTokenHistory.length - 1);
    const threshold = usage.contextWindow * COMPRESSION_THRESHOLD_RATIO;
    if (avgGrowthPerMessage > 0) {
      const remaining = Math.max(0, Math.ceil((threshold - last) / avgGrowthPerMessage));
      messagesLeftLabel = `~${remaining} message${remaining === 1 ? "" : "s"} until context is trimmed (estimate)`;
    }
  } else if (usage) {
    messagesLeftLabel = "Estimating... send a couple more messages";
  }

  const rateLimitPercent = rateLimit
    ? Math.min(100, (rateLimit.remainingRequests / rateLimit.limitRequests) * 100)
    : 0;
  const dailyUsedPercent = rateLimit
    ? Math.min(100, ((rateLimit.limitRequests - rateLimit.remainingRequests) / rateLimit.limitRequests) * 100)
    : 0;
  const dailyBarColor = rateLimitPercent < 10 ? "#c0392b" : "#2980b9";

  const reloadTasks = tasks.reload;
  useEffect(() => {
    if (visible && !thinking) void reloadTasks();
  }, [visible, thinking, reloadTasks]);

  // Keeps the newest message (or the thinking indicator) in view instead of
  // leaving the user staring at whatever was previously at the bottom.
  useEffect(() => {
    scrollViewRef.current?.scrollToEnd({ animated: true });
  }, [messages, thinking]);

  const isLowBalance = rateLimit != null && rateLimit.remainingRequests <= 100;
  useEffect(() => {
    if (isLowBalance && !wasLowBalance.current) {
      setDismissedLowBalance(false);
    }
    wasLowBalance.current = isLowBalance;
  }, [isLowBalance]);

  if (loadingHistory) {
    return (
      <View style={styles.center}>
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Modal visible={showStats} animationType="fade" transparent onRequestClose={() => setShowStats(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Usage</Text>
              <TouchableOpacity onPress={() => setShowStats(false)} hitSlop={8}>
                <Text style={styles.closeIcon}>✕</Text>
              </TouchableOpacity>
            </View>

            {usage || rateLimit ? (
              <>
                <RingChart
                  outerPercent={usagePercent}
                  outerColor={barColor}
                  innerPercent={dailyUsedPercent}
                  innerColor={dailyBarColor}
                />
                <View style={styles.modalLegend}>
                  <View style={styles.legendRow}>
                    <View style={[styles.legendDot, { backgroundColor: barColor }]} />
                    <Text style={styles.legendText}>
                      Context (outer):{" "}
                      {usage
                        ? `${usage.promptTokens.toLocaleString()} / ${usage.contextWindow.toLocaleString()} tokens (${usagePercent.toFixed(1)}%)`
                        : "—"}
                    </Text>
                  </View>
                  {messagesLeftLabel ? <Text style={styles.usageSubtext}>{messagesLeftLabel}</Text> : null}
                  <View style={styles.legendRow}>
                    <View style={[styles.legendDot, { backgroundColor: dailyBarColor }]} />
                    <Text style={styles.legendText}>
                      Daily (inner):{" "}
                      {rateLimit
                        ? `${rateLimit.remainingRequests.toLocaleString()} / ${rateLimit.limitRequests.toLocaleString()} left (${rateLimitProvider === "gemini" ? "Gemini" : "Groq"})`
                        : "—"}
                    </Text>
                  </View>
                </View>
              </>
            ) : (
              <Text style={styles.placeholder}>Send a message to see usage stats.</Text>
            )}
          </View>
        </View>
      </Modal>

      {serverStatus === "checking" ? (
        <View style={styles.wakingBanner}>
          <ActivityIndicator size="small" color="#8a6d1d" />
          <Text style={styles.wakingBannerText}>
            Waking up the assistant — may take up to a minute if it's been idle…
          </Text>
        </View>
      ) : null}

      {dueCount ? (
        <TouchableOpacity style={styles.dueStrip} onPress={onOpenToday} accessibilityRole="button">
          <Ionicons name="alarm-outline" size={16} color="#1b4f72" />
          <Text style={styles.dueText}>
            {dueCount} thing{dueCount === 1 ? "" : "s"} due today
          </Text>
          <Ionicons name="chevron-forward" size={16} color="#1b4f72" />
        </TouchableOpacity>
      ) : null}

      <ScrollView ref={scrollViewRef} style={styles.messages} contentContainerStyle={styles.messagesContent}>
        {messages.length === 0 ? (
          <>
            <Text style={styles.placeholder}>Say something to your assistant.</Text>
            <View style={styles.suggestions}>
              {SUGGESTIONS.map((s) => (
                <Chip
                  key={s.label}
                  label={s.name ? `${s.name}…` : s.label.trim() + (s.label.endsWith(" ") || s.label.endsWith("$") ? "…" : "")}
                  onPress={() => {
                    if (s.send) return void sendMessage(s.label);
                    setInput(s.label);
                    inputRef.current?.focus();
                  }}
                />
              ))}
            </View>
          </>
        ) : null}
        {messages.map((m, i) => (
          <View key={i} style={m.from === "you" ? styles.mine : styles.theirs}>
            {m.from === "system" ? (
              <Text style={styles.system}>{renderFormattedText(m.text)}</Text>
            ) : m.text ? (
              <View style={[styles.bubble, m.from === "you" ? styles.bubbleMine : styles.bubbleTheirs]}>
                <Text selectable style={m.from === "you" ? styles.you : styles.assistant}>
                  {renderFormattedText(m.text)}
                </Text>
              </View>
            ) : null}
            {m.files?.map((f) => <FileChip key={f.id} file={f} />)}
            {m.picked?.map((f, n) => (
              <Text key={n} style={styles.system}>
                📎 {f.name}
              </Text>
            ))}
            {i === failedMessageIndex && !thinking ? (
              <TouchableOpacity style={styles.retryButton} onPress={() => retryMessage(i)} hitSlop={8}>
                <Text style={styles.retryButtonText}>↻ Retry</Text>
              </TouchableOpacity>
            ) : null}
            {m.mapData ? (
              <View style={styles.wide}>
                <InlineMapCard mapData={m.mapData} onVerifyMap={() => sendMessage("Verify the map")} />
              </View>
            ) : null}
            {m.from === "assistant" ? <MessageActions text={m.text} /> : null}
            {m.from === "assistant" && (m.toolsUsed?.length || m.toolsFailed?.length) ? (
              <ApiUsedBadge toolsUsed={m.toolsUsed ?? []} toolsFailed={m.toolsFailed ?? []} />
            ) : null}
          </View>
        ))}
        {!thinking && followUps ? (
          <View style={styles.followUps}>
            {FOLLOW_UPS.map((f) => (
              <Chip key={f.label} label={f.label} onPress={() => void sendMessage(f.send)} />
            ))}
          </View>
        ) : null}
        {thinking ? (
          <View style={styles.thinkingIndicator}>
            <ActivityIndicator size="small" color="#888" />
            <Text style={styles.thinkingIndicatorText}>Thinking…</Text>
          </View>
        ) : null}
        {busy ? <Text style={styles.system}>Listening…</Text> : null}
      </ScrollView>

      {pendingThinking ? (
        <View style={styles.thinkingBox}>
          <Text style={styles.thinkingText}>{pendingThinking.reason}</Text>
          <Text style={styles.thinkingSubtext}>Think it through more carefully before answering?</Text>
          {resolvingThinking ? (
            <ActivityIndicator style={styles.spacing} />
          ) : (
            <View style={styles.thinkingButtons}>
              <Button label="Yes, think it through" onPress={() => resolveThinking("default")} />
              <Button quiet label="No, quick answer" onPress={() => resolveThinking("none")} />
            </View>
          )}
        </View>
      ) : null}

      {error ? <Text style={styles.error}>{error}</Text> : null}

      {isLowBalance && !dismissedLowBalance ? (
        <View style={styles.lowBalanceBanner}>
          <Text style={styles.lowBalanceText}>
            Only {rateLimit!.remainingRequests} message{rateLimit!.remainingRequests === 1 ? "" : "s"} left today (
            {rateLimitProvider === "gemini" ? "Gemini's" : "Groq's"} free-tier limit)
          </Text>
          <TouchableOpacity onPress={() => setDismissedLowBalance(true)} hitSlop={8}>
            <Text style={styles.closeIcon}>✕</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      <View style={styles.toolbar}>
        <TouchableOpacity style={styles.tool} onPress={toggleMuted} hitSlop={8} accessibilityRole="button" accessibilityLabel={muted ? "Unmute replies" : "Mute replies"}>
          <Ionicons name={muted ? "volume-mute-outline" : "volume-high-outline"} size={16} color="#666" />
          <Text style={styles.toolText}>{muted ? "Replies are silent" : "Replies read aloud"}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.tool} onPress={() => setShowStats(true)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Usage">
          <Ionicons name="stats-chart-outline" size={14} color="#666" />
          <Text style={styles.toolText}>Usage</Text>
        </TouchableOpacity>
      </View>

      {attached.length ? (
        <View style={styles.attachedRow}>
          {attached.map((f, i) => (
            <TouchableOpacity
              key={i}
              style={styles.attached}
              onPress={() => setAttached((prev) => prev.filter((_, n) => n !== i))}
              accessibilityLabel={`Remove ${f.name}`}
            >
              <Text style={styles.attachedText} numberOfLines={1}>
                {f.name} · {sizeLabel(f.size)}
              </Text>
              <Ionicons name="close" size={14} color="#555" />
            </TouchableOpacity>
          ))}
        </View>
      ) : pinned.length ? (
        <View style={styles.attachedRow}>
          <TouchableOpacity style={styles.attached} onPress={() => setPinned([])} accessibilityLabel="Stop asking about these files">
            <Text style={styles.attachedText} numberOfLines={1}>
              Still looking at {pinned.map((f) => f.name).join(", ")}
            </Text>
            <Ionicons name="close" size={14} color="#555" />
          </TouchableOpacity>
        </View>
      ) : null}

      <View style={styles.inputRow}>
        <TouchableOpacity style={styles.round} onPress={attach} accessibilityRole="button" accessibilityLabel="Attach a file or picture">
          <Ionicons name="attach" size={22} color="#333" />
        </TouchableOpacity>
        <TextInput
          ref={inputRef}
          style={styles.input}
          value={input}
          onChangeText={setInput}
          placeholder={attached.length ? "What should I do with it?" : recorderState.isRecording ? "Listening… tap stop when done" : "Or type a message"}
          placeholderTextColor="#999"
          onSubmitEditing={send}
          blurOnSubmit={false}
        />
        <TouchableOpacity
          style={[styles.round, recorderState.isRecording && styles.recording]}
          onPress={toggleRecording}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={recorderState.isRecording ? "Stop" : "Talk"}
        >
          <Ionicons name={recorderState.isRecording ? "stop" : "mic-outline"} size={22} color={recorderState.isRecording ? "#fff" : "#333"} />
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.round, styles.send, ((!input.trim() && !attached.length) || thinking) && styles.dim]}
          onPress={send}
          accessibilityRole="button"
          accessibilityLabel="Send"
        >
          <Ionicons name="arrow-up" size={22} color="#fff" />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, justifyContent: "center", alignItems: "center" },
  messages: { flex: 1 },
  messagesContent: { padding: 16, width: "100%", maxWidth: 760, alignSelf: "center" },
  placeholder: { fontFamily: fonts.regular, color: "#888", textAlign: "center", marginTop: 40 },
  mine: { alignItems: "flex-end", marginBottom: 10 },
  theirs: { alignItems: "flex-start", marginBottom: 10 },
  wide: { alignSelf: "stretch" },
  bubble: { maxWidth: "88%", borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9 },
  bubbleMine: { backgroundColor: "#111", borderBottomRightRadius: 4 },
  bubbleTheirs: { backgroundColor: "#f2f2f4", borderBottomLeftRadius: 4 },
  you: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: "#fff" },
  assistant: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22, color: "#111" },
  bold: { fontFamily: fonts.semiBold },
  link: { color: "#3b8fd1", textDecorationLine: "underline" },
  dueStrip: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 8, backgroundColor: "#eaf2f8" },
  dueText: { flex: 1, fontFamily: fonts.medium, fontSize: 13, color: "#1b4f72" },
  followUps: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 8 },
  suggestions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8, marginTop: 16 },
  system: { alignSelf: "center", textAlign: "center", fontFamily: fonts.regular, marginBottom: 2, fontStyle: "italic", color: "#888", fontSize: 12 },
  thinkingIndicator: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 4, marginBottom: 8 },
  thinkingIndicatorText: { fontFamily: fonts.regular, color: "#888", fontSize: 13 },
  error: { fontFamily: fonts.regular, color: "#c0392b", paddingHorizontal: 16 },
  retryButton: { marginTop: 4 },
  retryButtonText: { fontFamily: fonts.medium, fontSize: 12, color: "#2980b9" },
  wakingBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginHorizontal: 16,
    marginTop: 8,
    padding: 10,
    borderRadius: 8,
    backgroundColor: "#fff8e6",
    borderWidth: 1,
    borderColor: "#f0d99a",
  },
  wakingBannerText: { fontFamily: fonts.medium, fontSize: 12, color: "#8a6d1d", flex: 1 },
  usageSubtext: { fontFamily: fonts.regular, fontSize: 11, color: "#888", marginTop: 1, marginLeft: 16 },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.4)",
    justifyContent: "center",
    alignItems: "center",
  },
  modalCard: {
    backgroundColor: "#fff",
    borderRadius: 16,
    padding: 20,
    alignItems: "center",
    width: 300,
    maxWidth: "90%",
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    width: "100%",
    marginBottom: 12,
  },
  modalTitle: { fontFamily: fonts.semiBold, fontSize: 16, color: "#222" },
  closeIcon: { fontFamily: fonts.medium, fontSize: 16, color: "#888" },
  modalLegend: { marginTop: 16, width: "100%" },
  legendRow: { flexDirection: "row", alignItems: "center", marginTop: 8 },
  legendDot: { width: 10, height: 10, borderRadius: 5, marginRight: 8 },
  legendText: { fontFamily: fonts.medium, fontSize: 12, color: "#444", flexShrink: 1 },
  toolbar: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 16, paddingTop: 8, width: "100%", maxWidth: 760, alignSelf: "center", borderTopWidth: 1, borderTopColor: "#eee" },
  tool: { flexDirection: "row", alignItems: "center", gap: 5 },
  toolText: { fontFamily: fonts.medium, fontSize: 12, color: "#666" },
  round: { width: 42, height: 42, borderRadius: 21, backgroundColor: "#f0f0f0", justifyContent: "center", alignItems: "center" },
  recording: { backgroundColor: "#c0392b" },
  send: { backgroundColor: "#000" },
  dim: { opacity: 0.35 },
  lowBalanceBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginHorizontal: 16,
    marginBottom: 8,
    padding: 10,
    borderRadius: 8,
    backgroundColor: "#fdecea",
    borderWidth: 1,
    borderColor: "#f0b4ac",
  },
  lowBalanceText: { fontFamily: fonts.medium, fontSize: 12, color: "#8a291d", flex: 1, marginRight: 8 },
  thinkingBox: {
    marginHorizontal: 16,
    marginBottom: 8,
    padding: 12,
    borderRadius: 8,
    backgroundColor: "#fff8e6",
    borderWidth: 1,
    borderColor: "#f0d99a",
  },
  thinkingText: { fontFamily: fonts.medium, fontSize: 13, color: "#6b5a17" },
  thinkingSubtext: { fontFamily: fonts.regular, fontSize: 12, color: "#8a6d1d", marginTop: 4, marginBottom: 10 },
  thinkingButtons: { flexDirection: "row", gap: 12 },
  inputRow: {
    flexDirection: "row",
    padding: 12,
    paddingTop: 8,
    gap: 8,
    width: "100%",
    maxWidth: 760,
    alignSelf: "center",
  },
  attachedRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 12, paddingTop: 6, width: "100%", maxWidth: 760, alignSelf: "center" },
  attached: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    maxWidth: "100%",
    backgroundColor: "#f0f0f0",
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  attachedText: { fontFamily: fonts.medium, fontSize: 12, color: "#333", flexShrink: 1 },
  input: {
    fontFamily: fonts.regular,
    // Lets the box shrink on a narrow phone so Send stays on screen.
    minWidth: 0,
    flex: 1,
    borderWidth: 1,
    borderColor: "#ddd",
    borderRadius: 21,
    paddingHorizontal: 16,
    paddingVertical: 8,
    // Below 16px iOS Safari zooms the page on focus.
    fontSize: 16,
  },
  spacing: { marginTop: 4 },
});
