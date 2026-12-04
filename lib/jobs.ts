import { createHmac } from "node:crypto";
import { and, eq, asc, sql, inArray, ne } from "drizzle-orm";
import { db } from "./db";
import { books, runs, results, sourceSections } from "./schema";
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
export const sourceKey = (bookId: string) => `books/${bookId}/source.json`;
export const sourceFor = (id: string) => storage.json<Source>(sourceKey(id));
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
  const book = await bookRecord(id),
    key = `books/${id}/ranges/${start}.json`;
  try {
    await storage.head(key);
    await db()
      .update(books)
      .set({ extractedPages: sql`greatest(${books.extractedPages},${end})` })
      .where(eq(books.id, id));
    return;
  } catch (error) {
    if (
      (error as { $metadata?: { httpStatusCode: number } }).$metadata
        ?.httpStatusCode !== 404
    )
      throw error;
  }
  await extractCall(
    {
      action: "range",
      download: await storage.read(book.key),
      format: book.format,
      start,
      end,
      upload: await storage.upload(key, "application/json"),
    },
    timeout,
  );
  await db()
    .update(books)
    .set({ extractedPages: sql`greatest(${books.extractedPages},${end})` })
    .where(eq(books.id, id));
}
export async function finishExtraction(id: string, timeout?: number) {
  const book = await bookRecord(id);
  if (book.status === "cancelled") return;
  const sections: Section[] = [];
  let bytes = 0;
  for (let n = 0; n < book.pageCount; n += 20) {
    const chunk = await storage.get(`books/${id}/ranges/${n}.json`);
    bytes += chunk.byteLength;
    if (bytes > 104857600)
      throw new Error(
        "Extracted book exceeds 100 MiB; reduce image sizes before importing",
      );
    sections.push(...JSON.parse(Buffer.from(chunk).toString()));
  }
  if (!sections.some((s) => s.paragraphs.some((p) => p.text.trim())))
    throw new Error(
      "No usable text found. Scanned books require OCR, which is not enabled.",
    );
  const version = `${book.hash}:extract-v1`;
  const source: Source = {
    version,
    sections,
    warnings: [
      "Text extraction can lose layout, formulas, or table relationships. Inspect linked originals when needed.",
    ],
  };
  await storage.put(sourceKey(id), JSON.stringify(source));
  for (let n = 0; n < sections.length; n += 100)
    await db()
      .insert(sourceSections)
      .values(
        sections.slice(n, n + 100).map((section) => ({
          bookId: id,
          id: section.id,
          chapter: section.chapter,
          page: section.page,
          locations: section.paragraphs.map((p) => ({
            id: p.id,
            bbox: p.bbox,
          })),
          warnings: section.warnings,
        })),
      )
      .onConflictDoNothing();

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
    .set({ status: "ready", sourceVersion: version, error: null })
    .where(and(eq(books.id, id), ne(books.status, "cancelled")));
}
export async function completedResults(id: string) {
  return db()
    .select()
    .from(results)
    .where(eq(results.runId, id))
    .orderBy(asc(results.part));
}
export async function versionData(id: string) {
  const run = await runRecord(id);
  return storage.json<SectionCards[]>(
    `books/${run.bookId}/versions/${id}.json`,
  );
}
export async function publishRun(id: string) {
  const run = await runRecord(id);
  if (run.status === "cancelled") return;
  const data = await completedResults(id);
  if (data.length !== run.total)
    throw new Error("Run has uncovered sections; retry processing");
  await storage.put(
    `books/${run.bookId}/versions/${id}.json`,
    JSON.stringify(
      consolidate(
        data.map((r) => r.data),
        await sourceFor(run.bookId),
      ),
    ),
  );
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
