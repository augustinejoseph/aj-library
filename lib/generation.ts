import { requireAI } from "./features";
import { eq, and, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { db } from "./db";
import { attempts, results, runs, resultCards } from "./schema";
import { runRecord, sourceFor, publishRun } from "./jobs";
import { tasks, prompt, systemPrompt } from "./ai";
import { validateCards, generatedSchema } from "./model";
import { groqCompletion, unknownUsage, AIPaused } from "./groq";
import { MAX_OUTPUT_TOKENS } from "./ai";
export async function prepareStep(id: string) {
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
  requireAI();
  const initial = await runRecord(id);
  if (initial.status === "cancelled") return false;
  const source = await sourceFor(initial.bookId);
  const section = tasks(source, initial.promptVersion)[part];
  if (!section) throw new Error("Source section missing");
  const attemptId = randomUUID();
  await db()
    .insert(attempts)
    .values({
      id: attemptId,
      runId: id,
      part,
      status: "requesting",
      taskKey: `cards:${part}`,
      sectionTitle: `${section.chapter} · card passage ${part + 1}`,
      sectionIds: section.coveredSections || [section.id],
    });
  let accounting = unknownUsage();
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
      if (source.version !== run.sourceVersion)
        throw new Error("Source changed; start a new generation");
      const body = await groqCompletion(
        run.model,
        systemPrompt,
        prompt(section),
        generatedSchema,
        MAX_OUTPUT_TOKENS,
        (usage) => {
          accounting = usage;
        },
      );
      const data = validateCards(body, section, part);
      await tx
        .insert(results)
        .values({
          runId: id,
          part,
          sectionId: data.sectionId,
          coveredSections: data.coveredSections,
          categories: data.categories,
          gaps: data.gaps,
        })
        .onConflictDoNothing();
      if (data.cards.length)
        await tx.insert(resultCards).values(
          data.cards.map((card, ordinal) => ({
            ...card,
            runId: id,
            part,
            ordinal,
          })),
        );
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
    if (error instanceof AIPaused && !error.requested) {
      await db().delete(attempts).where(eq(attempts.id, attemptId));
      throw error;
    }
    await db()
      .update(attempts)
      .set({ ...accounting, status: "failed", error: String(error) })
      .where(eq(attempts.id, attemptId));
    throw error;
  }
}
export async function publishStep(id: string) {
  await publishRun(id);
}
