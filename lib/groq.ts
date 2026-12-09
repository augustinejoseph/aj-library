import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "./db";
import { aiQuota } from "./schema";
import { GROQ_MODELS, inputTokens } from "./ai";

const DAY = 86400000;
export class AIPaused extends Error {
  constructor(
    public resumeAt: Date,
    public requested = false,
  ) {
    super(`Groq quota pause. Resumes after ${resumeAt.toISOString()}.`);
  }
}
function limit(name: string, fallback: number) {
  const value = Number(process.env[name] || fallback);
  if (!Number.isSafeInteger(value) || value < 1)
    throw new Error(`${name} must be a positive integer`);
  return value;
}
export function resetMilliseconds(value: string | null): number {
  if (!value) return 0;
  if (/^\d+(\.\d+)?$/.test(value)) return Number(value) * 1000;
  const units: Record<string, number> = {
    ms: 1,
    s: 1000,
    m: 60000,
    h: 3600000,
    d: DAY,
  };
  const matches = [...value.matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h|d)/g)];
  if (matches.map((m) => m[0]).join("") !== value) return 0;
  return matches.reduce((n, m) => n + Number(m[1]) * units[m[2]], 0);
}
export function retryTime(headers: Headers, status: number, now = Date.now()) {
  const retry = headers.get("retry-after");
  let delay = retry
    ? /^\d+(\.\d+)?$/.test(retry)
      ? Number(retry) * 1000
      : Math.max(0, Date.parse(retry) - now) || 0
    : 0;
  for (const resource of ["requests", "tokens"]) {
    const remaining = headers.get(`x-ratelimit-remaining-${resource}`);
    if (remaining !== null && Number(remaining) <= 0)
      delay = Math.max(
        delay,
        resetMilliseconds(headers.get(`x-ratelimit-reset-${resource}`)),
      );
  }
  return new Date(now + Math.max(status === 429 ? 65000 : 0, delay));
}
export type Accounting = {
  providerId: string | null;
  input: number | null;
  output: number | null;
  cost: string | null;
};
export const unknownUsage = (): Accounting => ({
  providerId: null,
  input: null,
  output: null,
  cost: null,
});
export async function groqCompletion(
  model: string,
  system: string,
  user: string,
  schema: z.ZodType,
  maxOutput: number,
  onUsage: (usage: Accounting) => void,
) {
  if (!process.env.GROQ_API_KEY) throw new Error("Configure GROQ_API_KEY");
  if (!GROQ_MODELS.includes(model))
    throw new Error(
      "This run uses an old provider/model. Cancel it and generate a new Groq version.",
    );
  const reserved = inputTokens(system, user) + maxOutput;
  const minuteLimit = limit("GROQ_TOKENS_PER_MINUTE", 8000);
  const dayLimit = limit("GROQ_TOKENS_PER_DAY", 200000);
  if (reserved > minuteLimit || reserved > dayLimit)
    throw new Error(
      "This passage exceeds the configured Groq token budget. Increase the budget only if your account supports it.",
    );
  const reservation = await db("quota").transaction(async (tx) => {
    const now = new Date();
    await tx
      .insert(aiQuota)
      .values({ id: "groq", nextAt: now, dayStart: now })
      .onConflictDoNothing();
    const [quota] = await tx
      .select()
      .from(aiQuota)
      .where(eq(aiQuota.id, "groq"))
      .for("update");
    if (quota.nextAt > now) throw new AIPaused(quota.nextAt);
    const expired = now.getTime() - quota.dayStart.getTime() >= DAY;
    const dayStart = expired ? now : quota.dayStart;
    const tokens = expired ? 0 : quota.tokens;
    if (tokens + reserved > dayLimit)
      throw new AIPaused(new Date(dayStart.getTime() + DAY));
    // Persist before sending: a killed worker retains its reservation and cooldown.
    await tx
      .update(aiQuota)
      .set({
        dayStart,
        tokens: tokens + reserved,
        nextAt: new Date(now.getTime() + 65000),
      })
      .where(eq(aiQuota.id, "groq"));
    return { dayStart, reserved };
  });
  let response: Response | undefined;
  let actual: number | undefined;
  try {
    response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "library_result",
            strict: true,
            schema: z.toJSONSchema(schema),
          },
        },
        max_completion_tokens: maxOutput,
        reasoning_effort: "low",
        temperature: 0.2,
      }),
      signal: AbortSignal.timeout(45000),
    });
    if (response.status === 429) {
      actual = 0;
      throw new AIPaused(retryTime(response.headers, 429), true);
    }
    if (!response.ok)
      throw new Error(`Groq request failed (${response.status})`);
    const body = await response.json();
    const input =
      Number.isSafeInteger(body.usage?.prompt_tokens) &&
      body.usage.prompt_tokens >= 0
        ? body.usage.prompt_tokens
        : null;
    const output =
      Number.isSafeInteger(body.usage?.completion_tokens) &&
      body.usage.completion_tokens >= 0
        ? body.usage.completion_tokens
        : null;
    if (input !== null && output !== null) actual = input + output;
    onUsage({
      providerId: typeof body.id === "string" ? body.id : null,
      input,
      output,
      cost: actual === undefined ? null : "0",
    });
    if (body.choices?.[0]?.finish_reason !== "stop")
      throw new Error(
        "Groq output was incomplete; retry this unfinished passage",
      );
    return schema.parse(
      JSON.parse(body.choices?.[0]?.message?.content || "null"),
    );
  } finally {
    await db("quota").transaction(async (tx) => {
      const [quota] = await tx
        .select()
        .from(aiQuota)
        .where(eq(aiQuota.id, "groq"))
        .for("update");
      const nextAt = response
        ? retryTime(response.headers, response.status)
        : new Date(Date.now() + 65000);
      await tx
        .update(aiQuota)
        .set({
          nextAt: new Date(Math.max(quota.nextAt.getTime(), nextAt.getTime())),
          tokens:
            quota.tokens +
            (actual !== undefined &&
            quota.dayStart.getTime() === reservation.dayStart.getTime()
              ? actual - reservation.reserved
              : 0),
        })
        .where(eq(aiQuota.id, "groq"));
    });
  }
}
