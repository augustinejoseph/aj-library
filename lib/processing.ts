import { randomUUID } from "node:crypto";
import { and, eq, or, isNull, lt, inArray, asc } from "drizzle-orm";
import { db } from "./db";
import { books, runs, results } from "./schema";
import {
  bookRecord,
  inspectBook,
  extractRange,
  finishExtraction,
  failBook,
  failRun,
  publishRun,
} from "./jobs";
import { prepareStep, generateStep } from "./generation";

// A lease survives an interrupted request; completed work always lives in DB/R2.
export async function processBook(id: string) {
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
        const timeout = Math.min(180000, deadline - Date.now() - 15000);
        if (!book.pageCount) {
          await inspectBook(id, timeout);
          continue;
        }
        if (book.status === "queued")
          await db()
            .update(books)
            .set({ status: "extracting" })
            .where(and(eq(books.id, id), eq(books.status, "queued")));
        if (book.extractedPages < book.pageCount) {
          await extractRange(
            id,
            book.extractedPages,
            Math.min(book.pageCount, book.extractedPages + 20),
            timeout,
          );
          continue;
        }
        await finishExtraction(id, timeout);
        continue;
      }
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
      await prepareStep(run.id);
      const done = await db()
        .select({ part: results.part })
        .from(results)
        .where(eq(results.runId, run.id));
      const completed = new Set(done.map((r) => r.part));
      let next = 0;
      while (next < run.total && completed.has(next)) next++;
      if (next >= run.total) {
        await publishRun(run.id);
        runId = undefined;
        continue;
      }
      if (!(await generateStep(run.id, next))) break;
    }
    return { busy: false };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Processing failed";
    if (runId) await failRun(runId, message);
    else await failBook(id, message);
    throw error;
  } finally {
    await db()
      .update(books)
      .set({ processingLease: null, processingLeaseUntil: null })
      .where(and(eq(books.id, id), eq(books.processingLease, token)));
  }
}
