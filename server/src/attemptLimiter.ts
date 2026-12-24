// Held in memory, so a restart resets it. Enough for a single instance.
export function createAttemptLimiter(max: number, windowMs: number) {
  const attempts = new Map<string, { count: number; resetAt: number }>();

  return {
    // Counts before the password is checked, so parallel guesses can't all slip through.
    take(key: string): boolean {
      const now = Date.now();
      if (attempts.size > 10_000) {
        for (const [k, v] of attempts) if (v.resetAt <= now) attempts.delete(k);
      }
      const entry = attempts.get(key);
      if (!entry || entry.resetAt <= now) {
        attempts.set(key, { count: 1, resetAt: now + windowMs });
        return true;
      }
      entry.count += 1;
      return entry.count <= max;
    },
    clear(key: string) {
      attempts.delete(key);
    },
  };
}
