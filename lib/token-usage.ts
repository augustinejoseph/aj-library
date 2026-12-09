export type TokenUsage = {
  input: number;
  output: number;
  total: number;
  attempts: number;
  unavailable: number;
};
export type TokenAttempt = {
  part: number;
  input: number | null;
  output: number | null;
  taskKey?: string | null;
  sectionTitle?: string | null;
  sectionIds?: string[];
};
export function tokenUsage(
  attempts: readonly Pick<TokenAttempt, "input" | "output">[],
): TokenUsage {
  const input = attempts.reduce((n, a) => n + (a.input ?? 0), 0);
  const output = attempts.reduce((n, a) => n + (a.output ?? 0), 0);
  return {
    input,
    output,
    total: input + output,
    attempts: attempts.length,
    unavailable: attempts.filter((a) => a.input === null || a.output === null)
      .length,
  };
}
export function sectionTokenUsage(
  attempts: readonly TokenAttempt[],
  cardParts: number,
) {
  const sections = new Map<string, TokenAttempt[]>();
  for (const attempt of attempts) {
    const key = attempt.taskKey || `legacy:${attempt.part}`;
    const group = sections.get(key) || [];
    group.push(attempt);
    sections.set(key, group);
  }
  return [...sections].map(([key, group]) => ({
    key,
    title:
      group.find((a) => a.sectionTitle)?.sectionTitle ||
      (group[0].part < cardParts
        ? `Card passage ${group[0].part + 1}`
        : `Earlier summary step ${group[0].part - cardParts + 1}`),
    sectionIds: [...new Set(group.flatMap((a) => a.sectionIds || []))],
    usage: tokenUsage(group),
  }));
}
