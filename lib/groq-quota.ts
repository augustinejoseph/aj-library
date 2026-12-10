// Persisted with the shared quota row so separate workers use the same budget.
export type QuotaWindow = {
  requests: { id: string; at: number; tokens: number; pending: boolean }[];
  dailyRequests: number;
  providerTokens?: { remaining: number; resetAt: number };
  providerRequests?: { remaining: number; resetAt: number };
};
export const emptyWindow = (): QuotaWindow => ({
  requests: [],
  dailyRequests: 0,
});
const MINUTE = 61000; // Include a small margin at the rolling-window boundary.

export function quotaResumeAt(
  window: QuotaWindow,
  tokens: number,
  minuteLimit: number,
  dayReset: number,
  now: number,
): number | undefined {
  const active = window.requests.filter((r) => r.at + MINUTE > now);
  let remainingTokens = active.reduce((sum, r) => sum + r.tokens, 0);
  let remainingRequests = active.length;
  let resumeAt = now;
  for (const request of [...active].sort((a, b) => a.at - b.at)) {
    if (remainingTokens + tokens <= minuteLimit && remainingRequests < 30)
      break;
    resumeAt = request.at + MINUTE;
    remainingTokens -= request.tokens;
    remainingRequests--;
  }
  if (window.dailyRequests >= 1000) resumeAt = Math.max(resumeAt, dayReset);
  for (const [budget, needed] of [
    [window.providerTokens, tokens],
    [window.providerRequests, 1],
  ] as const) {
    if (budget && budget.resetAt > now && budget.remaining < needed)
      resumeAt = Math.max(resumeAt, budget.resetAt);
  }
  return resumeAt > now ? resumeAt : undefined;
}

export function reserveWindow(
  window: QuotaWindow,
  id: string,
  tokens: number,
  now: number,
): QuotaWindow {
  const next: QuotaWindow = {
    ...window,
    requests: [
      ...window.requests.filter((r) => r.at + MINUTE > now),
      { id, at: now, tokens, pending: true },
    ],
    dailyRequests: window.dailyRequests + 1,
  };
  for (const key of ["providerTokens", "providerRequests"] as const) {
    const budget = window[key];
    if (budget && budget.resetAt > now)
      next[key] = {
        ...budget,
        remaining: Math.max(
          0,
          budget.remaining - (key === "providerTokens" ? tokens : 1),
        ),
      };
  }
  return next;
}

export function reconcileWindow(
  window: QuotaWindow,
  id: string,
  actual: number | undefined,
  budgets: Pick<QuotaWindow, "providerTokens" | "providerRequests">,
  now: number,
): QuotaWindow {
  const pending = window.requests.filter((r) => r.id !== id && r.pending);
  const next = {
    ...window,
    requests: window.requests.map((r) =>
      r.id === id ? { ...r, tokens: actual ?? r.tokens, pending: false } : r,
    ),
  };
  const reservation = window.requests.find((r) => r.id === id);
  if (
    reservation &&
    actual !== undefined &&
    next.providerTokens &&
    next.providerTokens.resetAt > now
  )
    next.providerTokens = {
      ...next.providerTokens,
      remaining: Math.max(
        0,
        next.providerTokens.remaining + reservation.tokens - actual,
      ),
    };
  for (const key of ["providerTokens", "providerRequests"] as const) {
    const budget = budgets[key];
    if (!budget) continue;
    // Response headers may not include other requests still in flight.
    const remaining = Math.max(
      0,
      budget.remaining -
        (key === "providerTokens"
          ? pending.reduce((sum, r) => sum + r.tokens, 0)
          : pending.length),
    );
    const existing = next[key];
    next[key] = {
      remaining:
        existing && existing.resetAt > now
          ? Math.min(existing.remaining, remaining)
          : remaining,
      resetAt: Math.max(
        existing && existing.resetAt > now ? existing.resetAt : 0,
        budget.resetAt,
      ),
    };
  }
  return next;
}
