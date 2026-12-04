import { FatalError } from "workflow";
import { eq, and, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db } from "../lib/db";
import { attempts, results, runs } from "../lib/schema";
import {
  inspectBook,
  bookRecord,
  extractRange,
  finishExtraction,
  failBook,
  runRecord,
  sourceFor,
  publishRun,
  failRun,
} from "../lib/jobs";
import { tasks, prompt, systemPrompt } from "../lib/ai";
import { validateCards } from "../lib/model";
export async function inspectStep(id: string) {
  "use step";
  return inspectBook(id);
}
export async function rangeStep(id: string, start: number, end: number) {
  "use step";
  if ((await bookRecord(id)).status === "cancelled") return false;
  await extractRange(id, start, end);
  return true;
}
export async function finishStep(id: string) {
  "use step";
  await finishExtraction(id);
}
export async function failImportStep(id: string, error: string) {
  "use step";
  await failBook(id, error);
}
export async function prepareStep(id: string) {
  "use step";
  const run = await runRecord(id);
  if (run.status === "cancelled" || run.status === "done") return 0;
  const [claimed] = await db()
    .update(runs)
    .set({ status: "running", error: null })
    .where(and(eq(runs.id, id), eq(runs.status, "queued")))
    .returning();
  const current = claimed || (await runRecord(id));
  return current.status === "running" ? current.total : 0;
}
export async function generateStep(id: string, part: number) {
  "use step";
  const initial = await runRecord(id);
  if (initial.status === "cancelled") return false;
  const attemptId = randomUUID();
  await db()
    .insert(attempts)
    .values({ id: attemptId, runId: id, part, status: "requesting" });
  let accounting: {
    providerId: string | null;
    input: number | null;
    output: number | null;
    cost: string | null;
  } = { providerId: null, input: null, output: null, cost: null };
  try {
    const outcome = await db().transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${id + ":" + part},0))`,
      );
      const [run] = await tx.select().from(runs).where(eq(runs.id, id));
      if (run.status === "cancelled") return "cancelled";
      const [existing] = await tx
        .select()
        .from(results)
        .where(and(eq(results.runId, id), eq(results.part, part)));
      if (existing) return "existing";
      const source = await sourceFor(run.bookId);
      if (source.version !== run.sourceVersion)
        throw new FatalError("Source changed; start a new generation");
      const section = tasks(source)[part];
      if (!section) throw new FatalError("Source section missing");
      if (!process.env.OPENROUTER_API_KEY)
        throw new FatalError("Configure OPENROUTER_API_KEY");
      const response = await fetch(
        "https://openrouter.ai/api/v1/chat/completions",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: run.model,
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: prompt(section) },
            ],
            response_format: { type: "json_object" },
            max_tokens: 6000,
            temperature: 0.2,
            usage: { include: true },
          }),
          signal: AbortSignal.timeout(45000),
        },
      );
      if (!response.ok)
        throw new Error(`AI provider failed (${response.status})`);
      const body = await response.json(),
        usage = body.usage;
      accounting = {
        providerId: body.id || null,
        input: Number.isSafeInteger(usage?.prompt_tokens)
          ? usage.prompt_tokens
          : null,
        output: Number.isSafeInteger(usage?.completion_tokens)
          ? usage.completion_tokens
          : null,
        cost:
          typeof usage?.cost === "number" && Number.isFinite(usage.cost)
            ? String(usage.cost)
            : null,
      };
      const data = validateCards(
        JSON.parse(body.choices?.[0]?.message?.content || "null"),
        section,
        part,
      );
      await tx
        .insert(results)
        .values({ runId: id, part, data })
        .onConflictDoNothing();
      await tx
        .update(attempts)
        .set({ ...accounting, status: "done" })
        .where(eq(attempts.id, attemptId));
      await tx
        .update(runs)
        .set({
          completed: sql`(select count(*) from results where "runId"=${id})`,
        })
        .where(eq(runs.id, id));
      return "generated";
    });
    if (outcome !== "generated")
      await db().delete(attempts).where(eq(attempts.id, attemptId));
    return outcome !== "cancelled";
  } catch (error) {
    await db()
      .update(attempts)
      .set({ ...accounting, status: "failed", error: String(error) })
      .where(eq(attempts.id, attemptId));
    throw error;
  }
}
export async function publishStep(id: string) {
  "use step";
  await publishRun(id);
}
export async function failGenerationStep(id: string, error: string) {
  "use step";
  await failRun(id, error);
}
