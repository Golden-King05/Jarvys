import { useItems } from "./useLife";
import { api } from "../api";
import { useAuth } from "../AuthContext";
import type { Reading } from "./jw";

const NOTHING: Reading = { read: {}, last: null };

export function useReading() {
  const { baseUrl, token } = useAuth();
  const stored = useItems<Reading & { id: string }>("reading");
  const reading: Reading | null = stored.loading ? null : (stored.items[0] ?? NOTHING);

  async function mark(book: number, chapters: number[], read: boolean) {
    await stored.run(async () => {
      await api.markChapters(baseUrl, token!, book, chapters, read);
      await stored.reload();
    });
  }

  return { reading, mark, error: stored.error, loading: stored.loading };
}
