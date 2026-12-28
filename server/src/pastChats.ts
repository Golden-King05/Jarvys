// Looking back through the conversation, for things said too long ago to be
// sent along with each message.
import { db } from "./db.js";
import type { Tool } from "./personal.js";

export const asksAboutPast = (message: string) =>
  /\b(?:did (?:i|we|you) (?:say|tell|ask|mention|talk|decide)|(?:i|we|you) (?:told|said|talked|spoke|discussed|mentioned|asked)|what was (?:that|the) .{0,40}(?:you|i|we)|last (?:week|month|time)|the other day|a while (?:ago|back))\b/i.test(message);

export const PAST_PROMPT = "To find something said earlier in the conversation, use search_past_chats with one or two distinctive words; don't guess what was said.";

export function pastChatsTool(userId: string): Tool {
  return {
    declaration: {
      name: "search_past_chats",
      description: "Search the user's earlier messages with you, and your replies, for some words.",
      parameters: { type: "object", properties: { words: { type: "string", description: "One or two distinctive words to look for." } }, required: ["words"] },
    },
    run: async (args) => {
      const words = String(args.words ?? "")
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length > 2)
        .slice(0, 4);
      if (!words.length) return { error: "Give a word to look for." };
      const like = words.map(() => "lower(content) LIKE ? ESCAPE '\\'").join(" OR ");
      const { rows } = await db.execute({
        sql: `SELECT role, content, created_at FROM chat_messages WHERE user_id = ? AND (${like}) ORDER BY created_at DESC, rowid DESC LIMIT 8`,
        args: [userId, ...words.map((w) => `%${w.replace(/[\\%_]/g, "\\$&")}%`)],
      });
      if (!rows.length) return { found: [] };
      return { found: rows.reverse().map((r) => ({ who: r.role === "user" ? "user" : "you", on: String(r.created_at).slice(0, 10), said: String(r.content).slice(0, 300) })) };
    },
  };
}
