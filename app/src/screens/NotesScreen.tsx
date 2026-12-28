// Notes, and the facts Jarvys has been asked to remember.
import React, { useState } from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import ConfirmAction from "../components/ConfirmAction";
import { Card, Chips, Empty, kit, Loading, Problem, Screen } from "../components/kit";
import { Button, Field, ui } from "../components/ui";
import { useItems, type Memory, type Note } from "../utils/useLife";

const titleOf = (n: Note) => n.title.trim() || n.body.trim().split("\n")[0] || "Untitled";

function Editor({ note, onSave, onCancel, onRemove }: { note: Partial<Note>; onSave: (n: Partial<Note>) => Promise<boolean>; onCancel: () => void; onRemove?: () => void }) {
  const [title, setTitle] = useState(note.title ?? "");
  const [body, setBody] = useState(note.body ?? "");
  const [pinned, setPinned] = useState(note.pinned ?? false);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    if (!(await onSave({ title, body, pinned }))) setBusy(false);
  }

  return (
    <Card>
      <View style={{ gap: 8 }}>
        <Field value={title} onChangeText={setTitle} placeholder="Title (optional)" maxLength={120} />
        <Field value={body} onChangeText={setBody} placeholder="Write here" multiline autoFocus={!note.id} style={{ minHeight: 180 }} />
      </View>
      <View style={kit.buttons}>
        <Button label={busy ? "Saving…" : "Save"} onPress={save} disabled={busy || (!title.trim() && !body.trim())} />
        <Button quiet label="Cancel" onPress={onCancel} />
        <TouchableOpacity onPress={() => setPinned(!pinned)} style={{ marginLeft: "auto" }} hitSlop={8} accessibilityLabel={pinned ? "Unpin" : "Pin to the top"}>
          <Ionicons name={pinned ? "bookmark" : "bookmark-outline"} size={22} color="#000" />
        </TouchableOpacity>
      </View>
      {onRemove ? <ConfirmAction label="Delete note" warning="Delete this note? This can’t be undone." action="Delete" onConfirm={onRemove} /> : null}
    </Card>
  );
}

function Notes() {
  const notes = useItems<Note>("note");
  const [open, setOpen] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const wanted = search.trim().toLowerCase();
  const shown = notes.items
    .filter((n) => !wanted || `${n.title}\n${n.body}`.toLowerCase().includes(wanted))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt.localeCompare(a.createdAt));

  return (
    <>
      <View style={kit.addRow}>
        <Field value={search} onChangeText={setSearch} placeholder="Search notes" style={kit.grow} />
        <Button label="New" onPress={() => setOpen("new")} />
      </View>
      <Problem text={notes.error} />
      {open === "new" ? (
        <Editor
          note={{}}
          onCancel={() => setOpen(null)}
          onSave={async (n) => {
            const ok = await notes.add(n);
            if (ok) setOpen(null);
            return ok;
          }}
        />
      ) : null}
      {notes.loading ? <Loading /> : null}
      {!notes.loading && !shown.length ? <Empty>{wanted ? "No note has that in it." : "No notes yet. You can also tell Jarvys “note: …” in chat."}</Empty> : null}
      {shown.map((n) =>
        open === n.id ? (
          <Editor
            key={n.id}
            note={n}
            onCancel={() => setOpen(null)}
            onRemove={() => {
              setOpen(null);
              void notes.remove(n.id);
            }}
            onSave={async (patch) => {
              const ok = await notes.update(n.id, patch);
              if (ok) setOpen(null);
              return ok;
            }}
          />
        ) : (
          <TouchableOpacity key={n.id} onPress={() => setOpen(n.id)}>
            <Card>
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Text style={[kit.strong, kit.grow]} numberOfLines={1}>
                  {titleOf(n)}
                </Text>
                {n.pinned ? <Ionicons name="bookmark" size={16} color="#000" /> : null}
              </View>
              {(n.title.trim() ? n.body : n.body.split("\n").slice(1).join("\n")).trim() ? (
                <Text style={ui.muted} numberOfLines={3}>
                  {(n.title.trim() ? n.body : n.body.split("\n").slice(1).join("\n")).trim()}
                </Text>
              ) : null}
            </Card>
          </TouchableOpacity>
        )
      )}
    </>
  );
}

function Memories() {
  const memories = useItems<Memory>("memory");
  const [text, setText] = useState("");

  async function add() {
    if (text.trim() && (await memories.add({ text: text.trim() }))) setText("");
  }

  return (
    <>
      <Text style={[ui.muted, { marginBottom: 10 }]}>
        Jarvys keeps these in mind when it answers, so they are sent along to the AI service (Groq or Google). Leave out anything private you wouldn’t want there.
      </Text>
      <View style={kit.addRow}>
        <Field value={text} onChangeText={setText} placeholder="I prefer short answers" maxLength={300} style={kit.grow} onSubmitEditing={add} />
        <Button label="Add" onPress={add} disabled={!text.trim()} />
      </View>
      <Problem text={memories.error} />
      {memories.loading ? <Loading /> : null}
      {!memories.loading && !memories.items.length ? <Empty>Nothing yet. In chat you can say “remember that …”.</Empty> : null}
      {memories.items.length ? (
        <Card>
          {memories.items.map((m) => (
            <View key={m.id} style={[kit.row, kit.line]}>
              <Text style={[kit.text, kit.grow]}>{m.text}</Text>
              <TouchableOpacity onPress={() => void memories.remove(m.id)} hitSlop={10} accessibilityLabel={`Forget: ${m.text}`}>
                <Ionicons name="close" size={18} color="#999" />
              </TouchableOpacity>
            </View>
          ))}
        </Card>
      ) : null}
    </>
  );
}

export default function NotesScreen() {
  const [tab, setTab] = useState<"notes" | "memory">("notes");
  return (
    <Screen title="Notes">
      <Chips options={["notes", "memory"] as const} value={tab} onPick={setTab} labels={{ notes: "Notes", memory: "About me" }} />
      {tab === "notes" ? <Notes /> : <Memories />}
    </Screen>
  );
}
