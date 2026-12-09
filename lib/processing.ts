import { randomUUID } from "node:crypto";
import { and, eq, or, isNull, lt, inArray, asc, gt } from "drizzle-orm";
import { db } from "./db";
import { books, runs, results } from "./schema";
import {
  bookRecord,
  extractCall,
  ExtractionError,
  finishExtraction,
  failRun,
  publishRun,
} from "./jobs";
import { storage } from "./storage";
import { prepareStep, generateStep } from "./generation";
import { AIPaused } from "./groq";
import { generateSummaryStep } from "./summaries";
import { PROMPT_VERSION } from "./ai";

// A lease survives an interrupted request; completed work always lives in DB/R2.
export async function processBook(id: string, importOnly = false) {
  const token = randomUUID(),
    deadline = Date.now() + 230000;
  const [claimed] = await db()
    .update(books)
    .set({
      processingLease: token,
      processingLeaseUntil: new Date(Date.now() + 330000),
    })
    .where(
      and(
        eq(books.id, id),
        or(
          isNull(books.processingLeaseUntil),
          lt(books.processingLeaseUntil, new Date()),
        ),
      ),
    )
    .returning();
  if (!claimed) return { busy: true };
  let runId: string | undefined;
  try {
    while (Date.now() < deadline - 60000) {
      const book = await bookRecord(id);
      if (["queued", "extracting", "converting"].includes(book.status)) {
        const timeout = Math.min(210000, deadline - Date.now() - 15000);
        if (book.extractedPages < book.pageCount || !book.pageCount) {
          const progress = await extractCall(
            {
              action: "process",
              bookId: id,
              lease: token,
              download: await storage.read(book.key),
              format: book.format,
              hash: book.hash,
              start: book.extractedPages,
              inspect: !book.pageCount,
              coverUpload: !book.pageCount
                ? await storage.upload(`books/${id}/cover.png`, "image/png")
                : undefined,
              budget: Math.min(150, (timeout - 45000) / 1000),
            },
            timeout,
          );
          if (progress.stopped || !progress.complete) break;
        }
        await finishExtraction(
          id,
          Math.max(1000, deadline - Date.now() - 15000),
          token,
        );
        if (importOnly) break;
        continue;
      }
      if (importOnly) break;
      if (book.status !== "ready") break;
      const [run] = await db()
        .select()
        .from(runs)
        .where(
          and(eq(runs.bookId, id), inArray(runs.status, ["queued", "running"])),
        )
        .orderBy(asc(runs.createdAt))
        .limit(1);
      if (!run) break;
      runId = run.id;
      if (run.resumeAt && run.resumeAt > new Date())
        return { busy: false, resumeAt: run.resumeAt.toISOString() };
      if (run.promptVersion !== PROMPT_VERSION)
        throw new Error(
          "This unfinished run uses OpenRouter. Cancel it and generate a new Groq version.",
        );
      if (run.resumeAt)
        await db()
          .update(runs)
          .set({ resumeAt: null, error: null })
          .where(eq(runs.id, run.id));
      await prepareStep(run.id);
      const done = await db()
        .select({ part: results.part })
        .from(results)
        .where(eq(results.runId, run.id));
      const completed = new Set(done.map((r) => r.part));
      let next = 0;
      while (next < run.total && completed.has(next)) next++;
      if (next >= run.total) {
        if (!(await generateSummaryStep(run.id))) continue;
        await publishRun(run.id);
        runId = undefined;
        continue;
      }
      if (!(await generateStep(run.id, next))) break;
    }
    return { busy: false };
  } catch (error) {
    if (error instanceof AIPaused && runId) {
      await db()
        .update(runs)
        .set({ resumeAt: error.resumeAt, error: error.message })
        .where(
          and(eq(runs.id, runId), inArray(runs.status, ["queued", "running"])),
        );
      return { busy: false, resumeAt: error.resumeAt.toISOString() };
    }
    const message =
      error instanceof Error ? error.message : "Processing failed";
    if (runId) await failRun(runId, message);
    else if (error instanceof ExtractionError && error.permanent) {
      await db()
        .update(books)
        .set({ status: "failed", error: message })
        .where(
          and(
            eq(books.id, id),
            eq(books.processingLease, token),
            gt(books.processingLeaseUntil, new Date()),
            inArray(books.status, ["queued", "extracting", "converting"]),
          ),
        );
    }
    throw error;
  } finally {
    await db()
      .update(books)
      .set({ processingLease: null, processingLeaseUntil: null })
      .where(and(eq(books.id, id), eq(books.processingLease, token)));
  }
}
