// Keeping track of Bible reading.
import React, { useState } from "react";
import { Linking, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import ConfirmAction from "../components/ConfirmAction";
import { Bar, Card, kit, Loading, Problem, Screen } from "../components/kit";
import { Button, ui } from "../components/ui";
import { fonts } from "../theme";
import { BOOKS, chaptersRead, chapterUrl, nextChapter, TOTAL_CHAPTERS } from "../utils/jw";
import { useReading } from "../utils/useReading";

const SECTIONS = [
  { title: "Hebrew-Aramaic Scriptures", books: BOOKS.slice(0, 39) },
  { title: "Christian Greek Scriptures", books: BOOKS.slice(39) },
];

export default function ReadingScreen() {
  const { reading, mark, error } = useReading();
  const [openBook, setOpenBook] = useState<number | null>(null);
  const [picked, setPicked] = useState<number | null>(null);

  if (!reading) {
    return (
      <Screen title="Bible reading">
        <Problem text={error} />
        <Loading />
      </Screen>
    );
  }

  const done = chaptersRead(reading);
  const next = nextChapter(reading);
  const left = TOTAL_CHAPTERS - done;
  const percent = done && left ? Math.max(1, Math.min(99, Math.round((done / TOTAL_CHAPTERS) * 100))) : left ? 0 : 100;

  return (
    <Screen title="Bible reading">
      <Problem text={error} />
      <Card>
        <Text style={kit.strong}>
          {done.toLocaleString()} of {TOTAL_CHAPTERS.toLocaleString()} chapters · {percent}%
        </Text>
        <Bar part={done / TOTAL_CHAPTERS} style={{ marginTop: 8 }} />
        {left ? (
          <Text style={[ui.muted, { marginTop: 8 }]}>
            {Math.ceil(left / 365)} chapter{left > 365 ? "s" : ""} a day finishes what’s left within a year.
          </Text>
        ) : (
          <Text style={[ui.muted, { marginTop: 8 }]}>You’ve read the whole Bible. Wonderful!</Text>
        )}
        {next ? (
          <View style={kit.buttons}>
            <Button label={`Read ${BOOKS[next.book - 1].name} ${next.chapter}`} onPress={() => void Linking.openURL(chapterUrl(next.book, next.chapter))} />
            <Button quiet label="Mark as read" onPress={() => void mark(next.book, [next.chapter], true)} />
          </View>
        ) : null}
      </Card>

      {SECTIONS.map((section) => (
        <Card key={section.title} title={section.title}>
          {section.books.map((book) => {
            const read = reading.read[book.number] ?? [];
            const open = openBook === book.number;
            return (
              <View key={book.number} style={kit.line}>
                <TouchableOpacity
                  style={kit.row}
                  onPress={() => {
                    setOpenBook(open ? null : book.number);
                    setPicked(null);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: open }}
                >
                  <Text style={[kit.text, kit.grow]}>{book.name}</Text>
                  <Bar part={read.length / book.chapters} color={read.length === book.chapters ? "#27ae60" : "#000"} style={styles.mini} />
                  <Text style={[ui.muted, styles.count]}>
                    {read.length}/{book.chapters}
                  </Text>
                </TouchableOpacity>
                {open ? (
                  <View style={{ paddingBottom: 12 }}>
                    <View style={styles.grid}>
                      {Array.from({ length: book.chapters }, (_, i) => i + 1).map((chapter) => {
                        const on = read.includes(chapter);
                        return (
                          <TouchableOpacity
                            key={chapter}
                            style={[styles.cell, on && styles.cellOn, picked === chapter && styles.cellPicked]}
                            onPress={() => setPicked(picked === chapter ? null : chapter)}
                            accessibilityLabel={`${book.name} ${chapter}${on ? ", read" : ""}`}
                          >
                            <Text style={[styles.cellText, on && styles.cellTextOn]}>{chapter}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                    {picked ? (
                      <View style={kit.buttons}>
                        <Button label={`Open ${book.name} ${picked}`} onPress={() => void Linking.openURL(chapterUrl(book.number, picked))} />
                        <Button
                          quiet
                          label={read.includes(picked) ? "Mark unread" : "Mark as read"}
                          onPress={() => void mark(book.number, [picked], !read.includes(picked))}
                        />
                      </View>
                    ) : (
                      <Text style={[ui.muted, { marginTop: 8 }]}>Tap a chapter to open or mark it.</Text>
                    )}
                    {read.length < book.chapters ? (
                      <View style={kit.buttons}>
                        <Button
                          quiet
                          label="Mark the whole book read"
                          onPress={() => void mark(book.number, Array.from({ length: book.chapters }, (_, i) => i + 1), true)}
                        />
                      </View>
                    ) : null}
                    {read.length ? (
                      <ConfirmAction
                        label="Clear this book"
                        warning={`Mark all of ${book.name} as unread?`}
                        action="Clear it"
                        onConfirm={() => mark(book.number, read, false)}
                      />
                    ) : null}
                  </View>
                ) : null}
              </View>
            );
          })}
        </Card>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  mini: { width: 70, height: 6 },
  count: { width: 54, textAlign: "right" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  cell: { width: 40, height: 40, borderRadius: 8, borderWidth: 1, borderColor: "#ddd", alignItems: "center", justifyContent: "center" },
  cellOn: { backgroundColor: "#27ae60", borderColor: "#27ae60" },
  cellPicked: { borderColor: "#000", borderWidth: 2 },
  cellText: { fontFamily: fonts.medium, fontSize: 13, color: "#333" },
  cellTextOn: { color: "#fff" },
});
