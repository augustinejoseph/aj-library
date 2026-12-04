import { createHmac } from "node:crypto";
import { and, eq, asc, sql, inArray, ne } from "drizzle-orm";
import { db } from "./db";
import {
  books,
  runs,
  results,
  sourceSections,
  sourceParagraphs,
  extractionBatches,
  resultCards,
} from "./schema";
import { storage } from "./storage";
import {
  consolidate,
  type Source,
  type Section,
  type SectionCards,
} from "./model";
export async function bookRecord(id: string) {
  const [book] = await db().select().from(books).where(eq(books.id, id));
  if (!book) throw new Error("Book unavailable");
  return book;
}
export async function runRecord(id: string) {
  const [run] = await db().select().from(runs).where(eq(runs.id, id));
  if (!run) throw new Error("Run unavailable");
  return run;
}
export async function sourceFor(id: string): Promise<Source> {
  const book = await bookRecord(id);
  if (!book.sourceVersion) throw new Error("Book content is not ready");
  const sections = await db()
    .select()
    .from(sourceSections)
    .where(eq(sourceSections.bookId, id))
    .orderBy(asc(sourceSections.rangeStart), asc(sourceSections.ordinal));
  const paragraphs = await db()
    .select()
    .from(sourceParagraphs)
    .where(eq(sourceParagraphs.bookId, id))
    .orderBy(asc(sourceParagraphs.ordinal));
  const bySection = new Map<string, Section["paragraphs"]>();
  for (const p of paragraphs) {
    const group = bySection.get(p.sectionId) || [];
    group.push({
      id: p.id,
      text: p.text,
      ...(p.bbox ? { bbox: p.bbox } : {}),
      ...(p.image ? { image: p.image } : {}),
    });
    bySection.set(p.sectionId, group);
  }
  return {
    version: book.sourceVersion,
    warnings: book.sourceWarnings,
    sections: sections.map((s) => ({
      id: s.id,
      chapter: s.chapter,
      page: s.page,
      width: s.width,
      height: s.height,
      warnings: s.warnings,
      paragraphs: bySection.get(s.id) || [],
    })),
  };
}
export async function extractCall(
  payload: Record<string, unknown>,
  timeout = 180000,
) {
  const body = JSON.stringify(payload),
    time = String(Math.floor(Date.now() / 1000));
  const secret = process.env.AUTH_SECRET || "";
  if (secret.length < 32)
    throw new Error("AUTH_SECRET must have at least 32 characters");
  const base = process.env.AUTH_URL || process.env.NEXT_PUBLIC_APP_URL;
  if (!base) throw new Error("AUTH_URL is required for extraction");
  const response = await fetch(new URL("/api/extract", base), {
    method: "POST",
    body,
    headers: {
      "Content-Type": "application/json",
      "X-AJ-Time": time,
      "X-AJ-Signature": createHmac("sha256", secret)
        .update(`aj-library-extractor:${time}.${body}`)
        .digest("hex"),
      ...(process.env.VERCEL_AUTOMATION_BYPASS_SECRET
        ? {
            "x-vercel-protection-bypass":
              process.env.VERCEL_AUTOMATION_BYPASS_SECRET,
          }
        : {}),
    },
    signal: AbortSignal.timeout(Math.max(1000, timeout)),
  });
  const result = await response.json();
  if (!response.ok)
    throw new Error(result.error || "Extraction service failed");
  return result;
}
export async function inspectBook(id: string, timeout?: number) {
  const book = await bookRecord(id);
  if (book.status === "ready") return book.pageCount;
  if (book.status === "cancelled") return 0;
  await db()
    .update(books)
    .set({ status: "extracting", error: null })
    .where(and(eq(books.id, id), ne(books.status, "cancelled")));
  const metadata = await extractCall(
    {
      action: "inspect",
      download: await storage.read(book.key),
      format: book.format,
      hash: book.hash,
      coverUpload: await storage.upload(`books/${id}/cover.png`, "image/png"),
    },
    timeout,
  );
  await db()
    .update(books)
    .set({
      pageCount: metadata.pageCount,
      metadata,
      title: metadata.title || book.title,
      author: metadata.author || book.author,
    })
    .where(eq(books.id, id));
  return metadata.pageCount as number;
}
export async function extractRange(
  id: string,
  start: number,
  end: number,
  timeout?: number,
) {
  const book = await bookRecord(id);
  const [batch] = await db()
    .select()
    .from(extractionBatches)
    .where(
      and(eq(extractionBatches.bookId, id), eq(extractionBatches.start, start)),
    );
  if (batch && batch.end >= end) {
    await db()
      .update(books)
      .set({ extractedPages: sql`greatest(${books.extractedPages},${end})` })
      .where(eq(books.id, id));
    return;
  }
  await extractCall(
    {
      action: "range",
      bookId: id,
      download: await storage.read(book.key),
      format: book.format,
      start,
      end,
    },
    timeout,
  );
  const [saved] = await db()
    .select()
    .from(extractionBatches)
    .where(
      and(eq(extractionBatches.bookId, id), eq(extractionBatches.start, start)),
    );
  if (!saved || saved.end < end)
    throw new Error("Extraction batch was not saved");
  await db()
    .update(books)
    .set({ extractedPages: sql`greatest(${books.extractedPages},${end})` })
    .where(eq(books.id, id));
}
export async function finishExtraction(id: string, timeout?: number) {
  const book = await bookRecord(id);
  if (book.status === "cancelled") return;
  const batches = await db()
    .select()
    .from(extractionBatches)
    .where(eq(extractionBatches.bookId, id));
  for (let start = 0; start < book.pageCount; start += 20)
    if (
      !batches.some(
        (b) =>
          b.start === start && b.end >= Math.min(start + 20, book.pageCount),
      )
    )
      throw new Error("Extraction has missing batches; retry processing");
  const [text] = await db()
    .select({ id: sourceParagraphs.id })
    .from(sourceParagraphs)
    .where(
      and(
        eq(sourceParagraphs.bookId, id),
        sql`length(trim(${sourceParagraphs.text})) > 0`,
      ),
    )
    .limit(1);
  if (!text)
    throw new Error(
      "No usable text found. Scanned books require OCR, which is not enabled.",
    );
  const version = `${book.hash}:extract-v1`;

  if (book.format === "mobi") {
    if ((await bookRecord(id)).status === "cancelled") return;
    await db()
      .update(books)
      .set({ status: "converting" })
      .where(and(eq(books.id, id), ne(books.status, "cancelled")));
    await extractCall(
      {
        action: "convert",
        download: await storage.read(book.key),
        format: "mobi",
        title: book.title,
        author: book.author,
        upload: await storage.upload(
          `books/${id}/converted.epub`,
          "application/epub+zip",
        ),
      },
      timeout,
    );
  }
  await db()
    .update(books)
    .set({
      status: "ready",
      sourceVersion: version,
      sourceWarnings: [
        "Text extraction can lose layout, formulas, or table relationships. Inspect linked originals when needed.",
      ],
      error: null,
    })
    .where(and(eq(books.id, id), ne(books.status, "cancelled")));
}
export async function completedResults(id: string) {
  const groups = await db()
    .select()
    .from(results)
    .where(eq(results.runId, id))
    .orderBy(asc(results.part));
  const cards = await db()
    .select()
    .from(resultCards)
    .where(eq(resultCards.runId, id))
    .orderBy(asc(resultCards.ordinal));
  const byPart = new Map<number, SectionCards["cards"]>();
  for (const { runId: _runId, part, ordinal: _ordinal, ...card } of cards) {
    const group = byPart.get(part) || [];
    group.push(card);
    byPart.set(part, group);
  }
  return groups.map((g) => ({
    runId: g.runId,
    part: g.part,
    data: {
      sectionId: g.sectionId,
      ...(g.coveredSections ? { coveredSections: g.coveredSections } : {}),
      categories: g.categories,
      gaps: g.gaps,
      cards: byPart.get(g.part) || [],
    } satisfies SectionCards,
  }));
}
export async function versionData(id: string) {
  const run = await runRecord(id);
  if (run.status !== "done") throw new Error("Card version is not complete");
  return consolidate(
    (await completedResults(id)).map((r) => r.data),
    await sourceFor(run.bookId),
  );
}
export async function publishRun(id: string) {
  const run = await runRecord(id);
  if (run.status === "cancelled") return;
  const data = await completedResults(id);
  if (data.length !== run.total)
    throw new Error("Run has uncovered sections; retry processing");
  const suggestions = [
    ...new Set(data.flatMap((r) => r.data.categories)),
  ].slice(0, 30);
  await db().transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(runs)
      .where(eq(runs.id, id))
      .for("update");
    if (current.status === "cancelled") return;
    await tx
      .update(runs)
      .set({ status: "done", completed: data.length, error: null })
      .where(eq(runs.id, id));
    await tx.update(books).set({ suggestions }).where(eq(books.id, run.bookId));
  });
}
export async function failBook(id: string, error: string) {
  await db()
    .update(books)
    .set({ status: "failed", error })
    .where(and(eq(books.id, id), ne(books.status, "cancelled")));
}
export async function failRun(id: string, error: string) {
  await db()
    .update(runs)
    .set({ status: "failed", error })
    .where(and(eq(runs.id, id), inArray(runs.status, ["running", "queued"])));
}
