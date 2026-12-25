import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import type { FamilyTreeView } from "../api";
import { fonts } from "../theme";
import ConfirmAction from "./ConfirmAction";
import { Button, ui } from "./ui";

interface Props {
  access: Pick<FamilyTreeView, "helperEmail" | "jarvysAccess" | "changes">;
  people: number;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onHelper: () => void;
  onJarvys: () => void;
  onUndo: () => void;
  onRefresh: () => void;
  onReplace: () => void;
  onRemove: () => void;
}

// Everything about the tree as a whole, kept away from the people in it.
export default function TreeSettings(props: Props) {
  const { access, busy } = props;
  const card = (title: string, children: React.ReactNode) => (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>{title}</Text>
      {children}
    </View>
  );
  return (
    <View style={styles.cover}>
      <View style={styles.header}>
        <Text style={styles.title}>Tree settings</Text>
        <TouchableOpacity onPress={props.onClose} style={styles.close} accessibilityLabel="Close settings">
          <Ionicons name="close" size={24} color="#000" />
        </TouchableOpacity>
      </View>
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        <View style={styles.column}>
          {props.error ? <Text style={ui.error}>{props.error}</Text> : null}
          {card(
            "Claude's access",
            <>
              <Text style={ui.muted}>
                {access.helperEmail ? "Claude can view and edit this tree." : "Off. Claude can't see this tree."}
              </Text>
              <Button
                quiet
                disabled={busy}
                label={access.helperEmail ? "Turn off Claude's access" : "Let Claude view and edit"}
                onPress={props.onHelper}
              />
            </>
          )}
          {card(
            "Jarvys's access",
            <>
              <Text style={ui.muted}>
                {access.jarvysAccess
                  ? "Jarvys can view and edit this tree from Chat."
                  : "Off. Turning it on sends the family details you ask about to the AI service behind Jarvys; free plans may keep them."}
              </Text>
              <Button
                quiet
                disabled={busy}
                label={access.jarvysAccess ? "Turn off Jarvys's access" : "Let Jarvys view and edit"}
                onPress={props.onJarvys}
              />
            </>
          )}
          {access.changes.length
            ? card(
                "Recent changes",
                access.changes.map((change, i) => (
                  <View key={change.id} style={styles.change}>
                    <Text style={ui.body}>
                      {change.author}: {change.summary}
                    </Text>
                    <Text style={ui.muted}>Why: {change.reason}</Text>
                    {i === 0 ? (
                      <ConfirmAction
                        label="Undo this change"
                        warning="This takes the newest change back out of your tree."
                        action="Undo it"
                        disabled={busy}
                        onConfirm={props.onUndo}
                      />
                    ) : null}
                  </View>
                ))
              )
            : null}
          {card(
            "Your tree",
            <>
              <Text style={ui.muted}>{props.people.toLocaleString()} people</Text>
              <Button quiet disabled={busy} label="Refresh tree" onPress={props.onRefresh} />
              <ConfirmAction
                label="Replace with a newer file"
                warning="The new file replaces this tree. Edits made here, including people added here, are lost unless the new file has them."
                action="Choose a file"
                disabled={busy}
                onConfirm={props.onReplace}
              />
              <ConfirmAction
                label="Remove this tree"
                warning="This removes your whole tree and its edit history. Profiles and documents are kept, but you can't reach them without a tree."
                action="Remove tree"
                word="REMOVE"
                disabled={busy}
                onConfirm={props.onRemove}
              />
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  cover: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "#f6f6f6" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingLeft: 16,
    paddingRight: 8,
    paddingVertical: 6,
    backgroundColor: "#fff",
    borderBottomWidth: 1,
    borderBottomColor: "#eee",
  },
  title: { fontFamily: fonts.semiBold, fontSize: 17 },
  close: { padding: 8 },
  page: { padding: 14, paddingBottom: 60, alignItems: "center" },
  column: { width: "100%", maxWidth: 560, gap: 12 },
  card: { backgroundColor: "#fff", borderRadius: 12, borderWidth: 1, borderColor: "#eee", padding: 14, gap: 10, alignItems: "flex-start" },
  cardTitle: { fontFamily: fonts.semiBold, fontSize: 15 },
  change: { alignSelf: "stretch", gap: 3 },
});
