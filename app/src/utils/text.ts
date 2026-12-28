const minutes = (words: number, perMinute: number) => {
  const seconds = Math.round((words / perMinute) * 60);
  return seconds < 60 ? `${seconds} sec` : `${Math.floor(seconds / 60)} min${seconds % 60 ? ` ${seconds % 60} sec` : ""}`;
};

export function countText(text: string) {
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  return {
    words,
    characters: text.length,
    sentences: words ? Math.max(1, (text.match(/[.!?]+(\s|$)/g) ?? []).length) : 0,
    // An unhurried speaking pace, and an ordinary reading one.
    speaking: minutes(words, 140),
    reading: minutes(words, 230),
  };
}

const LETTERS = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";
const SETS = { mixed: [LETTERS, "23456789", "!@#$%&*?-_+="], letters: [LETTERS, "23456789"], numbers: ["0123456789"] };

// Look-alikes (l, I, O, 0, 1) are left out. `random` gives random bytes.
export function makePassword(length: number, kind: keyof typeof SETS, random: (n: number) => Uint8Array): string {
  const sets = SETS[kind];
  const all = sets.join("");
  // Throwing away the top bytes keeps every character equally likely.
  const pick = (from: string) => {
    const limit = 256 - (256 % from.length);
    let byte = random(1)[0];
    while (byte >= limit) byte = random(1)[0];
    return from[byte % from.length];
  };
  for (;;) {
    const password = Array.from({ length }, () => pick(all)).join("");
    // At least one of each kind, or try again.
    if (length < sets.length || sets.every((s) => [...password].some((c) => s.includes(c)))) return password;
  }
}
