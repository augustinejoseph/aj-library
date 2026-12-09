import { aiEnabled, requireAI } from "@/lib/features";
import { auth, ownerId } from "@/auth";
import { allowed, sameOrigin } from "@/lib/access";
import { db, sql as connection } from "@/lib/db";
import { books, runs, attempts, settings } from "@/lib/schema";
import { and, eq, desc, asc, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { storage } from "@/lib/storage";
import {
  validateUpload,
  mimeTypes,
  mutationSchema,
  applyMutation,
  type ReadingState,
} from "@/lib/model";
import { privateJson } from "@/lib/private-json";
import { sourceFor, versionData } from "@/lib/jobs";
import {
  models,
  estimate,
  PROMPT_VERSION,
  defaultModel,
  GROQ_MODELS,
} from "@/lib/ai";
import { signQuote, readQuote } from "@/lib/quotes";
import { backgroundImportsEnabled, requestImport } from "@/lib/import-queue";
import { processBook } from "@/lib/processing";
export const runtime = "nodejs";
export const maxDuration = 300;
const uuid = z.string().uuid();
async function handle(
  req: Request,
  { params }: { params: Promise<{ path: string[] }> },
) {
  try {
    const session = await auth();
    if (!allowed(session?.user?.email))
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    if (req.method !== "GET" && !sameOrigin(req))
      return Response.json({ error: "Invalid origin" }, { status: 403 });
    const owner = ownerId(session!.user!.email!),
      p = (await params).path,
      method = req.method;
    if (p[0] === "models" && method === "GET")
      return Response.json(await models());
    if (p[0] === "settings") {
      if (method === "GET") {
        const [row] = await db()
          .select()
          .from(settings)
          .where(eq(settings.owner, owner));
        const [usage] = await db()
          .select({
            input: sql<number>`coalesce(sum(${attempts.input}), 0)`.mapWith(
              Number,
            ),
            output: sql<number>`coalesce(sum(${attempts.output}), 0)`.mapWith(
              Number,
            ),
            attempts: sql<number>`count(*)`.mapWith(Number),
            unavailable:
              sql<number>`count(*) filter (where ${attempts.input} is null or ${attempts.output} is null)`.mapWith(
                Number,
              ),
          })
          .from(attempts)
          .innerJoin(runs, eq(attempts.runId, runs.id))
          .innerJoin(books, eq(runs.bookId, books.id))
          .where(eq(books.owner, owner));
        return privateJson({
          usage: { ...usage, total: usage.input + usage.output },
          aiEnabled: aiEnabled(),
          model:
            row?.model && GROQ_MODELS.includes(row.model)
              ? row.model
              : defaultModel(),
        });
      }
      if (method === "PUT") {
        const data = z
          .object({ model: z.string().min(1).max(200) })
          .parse(await req.json());
        if (!GROQ_MODELS.includes(data.model))
          throw new Error("Choose a supported Groq model");
        await db()
          .insert(settings)
          .values({ owner, ...data })
          .onConflictDoUpdate({ target: settings.owner, set: data });
        return Response.json(data);
      }
    }
    if (p[0] !== "books")
      return Response.json({ error: "Not found" }, { status: 404 });
    if (p.length === 1) {
      if (method === "GET") {
        const library = await db()
          .select()
          .from(books)
          .where(eq(books.owner, owner))
          .orderBy(desc(books.createdAt));
        const active = await db()
          .select({ bookId: runs.bookId })
          .from(runs)
          .innerJoin(books, eq(runs.bookId, books.id))
          .where(
            and(
              eq(books.owner, owner),
              inArray(runs.status, ["queued", "running"]),
            ),
          );
        const pending = new Set(active.map((r) => r.bookId));
        return Response.json(
          library.map((book) => ({
            ...book,
            backgroundImport: backgroundImportsEnabled(),
            processing:
              pending.has(book.id) ||
              ["queued", "extracting", "converting"].includes(book.status),
          })),
        );
      }
      if (method === "POST") {
        const data = z
          .object({
            name: z.string().min(1).max(300),
            size: z.number().int(),
            hash: z.string().regex(/^[a-f0-9]{64}$/),
          })
          .parse(await req.json());
        const format = validateUpload(
          data.name,
          data.size,
          Number(process.env.MAX_UPLOAD_BYTES || 104857600),
        );
        const title = data.name.replace(/\.[^.]+$/, "");
        const filename =
          title.replace(/[\\/\u0000-\u001f\u007f]/g, "_").trim() || "Book";
        const id = crypto.randomUUID(),
          key = `books/${id}/${filename}.${format}`;
        const [book] = await db()
          .insert(books)
          .values({
            id,
            key,
            owner,
            hash: data.hash,
            title,
            format,
            size: data.size,
          })
          .onConflictDoNothing()
          .returning();
        const existing =
          book ||
          (
            await db()
              .select()
              .from(books)
              .where(and(eq(books.owner, owner), eq(books.hash, data.hash)))
          )[0];
        if (existing.status !== "uploading") {
          if (["queued", "extracting", "converting"].includes(existing.status))
            await requestImport(existing.id);
          return Response.json({
            book: { ...existing, backgroundImport: backgroundImportsEnabled() },
            duplicate: true,
          });
        }
        return Response.json({
          book: { ...existing, backgroundImport: backgroundImportsEnabled() },
          uploadUrl: await storage.upload(
            existing.key,
            mimeTypes[existing.format as keyof typeof mimeTypes],
            existing.size,
          ),
          mime: mimeTypes[format],
        });
      }
    }
    const id = uuid.parse(p[1]);
    const [book] = await db()
      .select()
      .from(books)
      .where(and(eq(books.id, id), eq(books.owner, owner)));
    if (!book)
      return Response.json({ error: "Book not found" }, { status: 404 });
    if (p.length === 2) {
      if (method === "GET") return Response.json(book);
      if (method === "DELETE") {
        await db().transaction(async (tx) => {
          const [locked] = await tx
            .select()
            .from(books)
            .where(and(eq(books.id, id), eq(books.owner, owner)))
            .for("update");
          if (!locked) throw new Error("Book not found");
          if (
            locked.processingLeaseUntil &&
            locked.processingLeaseUntil > new Date()
          )
            throw new Error(
              "Book is processing; try deleting again when it finishes",
            );
          await Promise.all([
            storage.remove(`books/${id}/cover.png`),
            storage.remove(`books/${id}/converted.epub`),
          ]);
          await storage.remove(locked.key);
          await tx
            .delete(books)
            .where(and(eq(books.id, id), eq(books.owner, owner)));
        });
        return Response.json({ ok: true });
      }
      if (method === "PATCH") {
        const data = z
          .object({
            title: z.string().trim().min(1).max(300),
            author: z.string().trim().max(300),
            categories: z.array(z.string().trim().min(1).max(60)).max(30),
          })
          .parse(await req.json());
        await db()
          .update(books)
          .set({ ...data, categories: [...new Set(data.categories)] })
          .where(eq(books.id, id));
        return Response.json({ ok: true });
      }
    }
    if (p[2] === "status" && method === "GET") {
      const [active] = await db()
        .select({ id: runs.id })
        .from(runs)
        .where(
          and(eq(runs.bookId, id), inArray(runs.status, ["queued", "running"])),
        )
        .limit(1);
      return Response.json({
        ...book,
        backgroundImport: backgroundImportsEnabled(),
        processing:
          !!active ||
          ["queued", "extracting", "converting"].includes(book.status),
      });
    }
    if (p[2] === "process" && method === "POST")
      return Response.json(await processBook(id));
    if (p[2] === "finalize" && method === "POST") {
      if (book.status !== "uploading") {
        if (["queued", "extracting", "converting"].includes(book.status))
          await requestImport(id);
        return Response.json({ book, duplicate: true });
      }
      const head = await storage.head(book.key);
      if (head.ContentLength !== book.size) {
        await storage.remove(book.key);
        throw new Error("Uploaded size differs from the declared size");
      }
      await db()
        .update(books)
        .set({ status: "queued", error: null })
        .where(and(eq(books.id, id), eq(books.status, "uploading")));
      await requestImport(id);
      return Response.json({ ok: true });
    }
    if (p[2] === "cancel-import" && method === "POST") {
      await db()
        .update(books)
        .set({
          status: "cancelled",
          error:
            "Remaining extraction was cancelled. The original file is preserved.",
        })
        .where(
          and(
            eq(books.id, id),
            inArray(books.status, ["queued", "extracting", "converting"]),
          ),
        );
      return Response.json({ ok: true });
    }
    if (p[2] === "retry-import" && method === "POST") {
      const [claimed] = await db()
        .update(books)
        .set({ status: "queued", error: null })
        .where(
          and(eq(books.id, id), inArray(books.status, ["failed", "cancelled"])),
        )
        .returning();
      if (!claimed)
        throw new Error("Only a failed or cancelled import can be retried");
      await requestImport(id);
      return Response.json({ ok: true });
    }
    if (p[2] === "source" && method === "GET")
      return privateJson(await sourceFor(id));
    if (p[2] === "file" && method === "GET") {
      const kind = new URL(req.url).searchParams.get("kind");
      const key =
        kind === "cover"
          ? `books/${id}/cover.png`
          : kind === "converted" && book.format === "mobi"
            ? `books/${id}/converted.epub`
            : book.key;
      return Response.json({ url: await storage.read(key) });
    }
    if (p[2] === "estimate" && method === "POST") {
      if (book.status !== "ready")
        throw new Error("Wait for book extraction to complete");
      const { model } = z
        .object({ model: z.string().min(1).max(200) })
        .parse(await req.json());
      const selected = (await models()).find((m) => m.id === model);
      if (!selected) throw new Error("Choose an available Groq model");
      const source = await sourceFor(id),
        e = estimate(source, selected);
      const quote = {
        bookId: id,
        model,
        sourceVersion: source.version,
        promptVersion: PROMPT_VERSION,
        pricing: e.pricing,
        estimate: { input: e.input, output: e.output, cost: e.cost },
        total: e.total,
        expires: Date.now() + 15 * 60000,
      };
      return Response.json({ ...quote, token: signQuote(quote) });
    }
    if (p[2] === "runs") {
      if (p.length === 3 && method === "GET") {
        const rows = await db()
          .select()
          .from(runs)
          .where(eq(runs.bookId, id))
          .orderBy(desc(runs.createdAt));
        const usage = await db()
          .select()
          .from(attempts)
          .innerJoin(runs, eq(attempts.runId, runs.id))
          .where(eq(runs.bookId, id))
          .orderBy(asc(attempts.part), asc(attempts.createdAt));
        return privateJson(
          rows.map((run) => ({
            ...run,
            attempts: usage
              .filter((a) => a.attempts.runId === run.id)
              .map((a) => a.attempts),
          })),
        );
      }
      if (p.length === 3 && method === "POST") {
        requireAI();
        const body = z
          .object({ id: uuid, token: z.string().max(10000) })
          .parse(await req.json());
        const quote = readQuote(body.token);
        if (quote.bookId !== id || quote.sourceVersion !== book.sourceVersion)
          throw new Error("Estimate does not match this book");
        if (
          quote.promptVersion !== PROMPT_VERSION ||
          !GROQ_MODELS.includes(quote.model)
        )
          throw new Error("Request a new Groq estimate");
        await connection().begin(async (tx) => {
          await tx`select pg_advisory_xact_lock(hashtextextended(${id},0))`;
          const [old] = await tx`select * from runs where id=${body.id}`;
          if (old) {
            if (old.bookId !== id) throw new Error("Run ID unavailable");
            return false;
          }
          const [active] =
            await tx`select id from runs where "bookId"=${id} and status in ('queued','running')`;
          if (active)
            throw new Error("This book already has a generation in progress");
          await tx`insert into runs(id,"bookId",model,"sourceVersion","promptVersion",status,pricing,estimate,total) values(${body.id},${id},${quote.model},${quote.sourceVersion},${PROMPT_VERSION},'queued',${JSON.stringify(quote.pricing)}::jsonb,${JSON.stringify(quote.estimate)}::jsonb,${quote.total})`;
          return true;
        });
        return Response.json({ id: body.id });
      }
      const runId = uuid.parse(p[3]);
      const [run] = await db()
        .select()
        .from(runs)
        .where(and(eq(runs.id, runId), eq(runs.bookId, id)));
      if (!run) throw new Error("Run not found");
      if (p[4] === "cards" && method === "GET") {
        if (run.status !== "done")
          throw new Error("Card version is not complete");
        return privateJson(await versionData(runId));
      }
      if (p[4] === "activate" && method === "POST") {
        if (run.status !== "done")
          throw new Error("Only completed versions can be selected");
        await db()
          .update(books)
          .set({ activeVersion: runId })
          .where(eq(books.id, id));
        return Response.json({ ok: true });
      }
      if (p[4] === "cancel" && method === "POST") {
        await db()
          .update(runs)
          .set({ status: "cancelled" })
          .where(and(eq(runs.id, runId), eq(runs.status, "running")));
        await db()
          .update(runs)
          .set({ status: "cancelled" })
          .where(and(eq(runs.id, runId), eq(runs.status, "queued")));
        return Response.json({ ok: true });
      }
      if (p[4] === "retry" && method === "POST") {
        requireAI();
        if (run.promptVersion !== PROMPT_VERSION)
          throw new Error("Generate a new Groq version for this book");
        if (run.status !== "failed")
          throw new Error(
            "Only failed runs can be retried; cancelled runs remain archived",
          );
        await connection().begin(async (tx) => {
          await tx`select pg_advisory_xact_lock(hashtextextended(${id},0))`;
          const [active] =
            await tx`select id from runs where "bookId"=${id} and status in ('queued','running')`;
          if (active)
            throw new Error(
              "A generation is already in progress for this book",
            );
          const rows =
            await tx`update runs set status='queued',error=null,"resumeAt"=null where id=${runId} and status='failed' returning id`;
          return rows.length > 0;
        });
        return Response.json({ ok: true });
      }
    }
    if (p[2] === "sync") {
      if (method === "GET") return Response.json(book.state);
      if (method === "POST") {
        const mutations = z
          .array(mutationSchema)
          .max(100)
          .parse(await req.json());
        const state = await connection().begin(async (tx) => {
          const [row] =
            await tx`select state from books where id=${id} and owner=${owner} for update`;
          let state = row.state as ReadingState;
          for (const m of mutations) {
            const [receipt] =
              await tx`select id,"bookId" from receipts where id=${m.id}`;
            if (receipt) {
              if (receipt.bookId !== id)
                throw new Error("Mutation ID unavailable");
              continue;
            }
            if (m.kind === "progress" && Date.parse(m.at) > Date.now() + 300000)
              throw new Error(
                "Device clock is ahead; correct it before syncing",
              );
            state = applyMutation(state, m);
            await tx`insert into receipts(id,"bookId") values(${m.id},${id})`;
          }
          await tx`update books set state=${JSON.stringify(state)}::jsonb where id=${id}`;
          return state;
        });
        return Response.json(state);
      }
    }
    return Response.json({ error: "Not found" }, { status: 404 });
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Request failed");
    return Response.json(
      {
        error:
          error instanceof z.ZodError
            ? "Invalid request data"
            : error instanceof Error
              ? error.message
              : "Request failed",
      },
      { status: 400 },
    );
  }
}
export {
  handle as GET,
  handle as POST,
  handle as PATCH,
  handle as PUT,
  handle as DELETE,
};
