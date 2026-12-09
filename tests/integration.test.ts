import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  json: vi.fn(),
  put: vi.fn(),
  read: vi.fn(async () => "https://private.invalid/signed"),
  upload: vi.fn(async () => "https://private.invalid/upload"),
  head: vi.fn(async () => ({ ContentLength: 20 })),
  get: vi.fn(),
}));
vi.mock("../auth", () => ({
  auth: mocks.auth,
  ownerId: (email: string) => email,
}));
vi.mock("../lib/storage", () => ({
  storage: {
    json: mocks.json,
    put: mocks.put,
    read: mocks.read,
    upload: mocks.upload,
    head: mocks.head,
    get: mocks.get,
  },
}));
import { db, sql as connection } from "../lib/db";
import {
  books,
  users,
  runs,
  results,
  attempts,
  sourceSections,
  sourceParagraphs,
  extractionBatches,
  resultCards,
} from "../lib/schema";
import { POST, GET } from "../app/api/library/[...path]/route";
import { generateStep, prepareStep, publishStep } from "../lib/generation";
import { processBook } from "../lib/processing";
import { signQuote } from "../lib/quotes";
import type { Source } from "../lib/model";
const url = process.env.AJ_LIBRARY_TEST_DB;
const enabled =
  !!url &&
  new URL(url).hostname === "127.0.0.1" &&
  new URL(url).port === "55438";
if (enabled) process.env.DATABASE_URL = url;
const bookId = randomUUID(),
  owner = "integration-" + randomUUID() + "@example.com";
const source: Source = {
  version: "v1",
  warnings: [],
  sections: [
    {
      id: "p1",
      chapter: "Chapter",
      page: 1,
      width: 100,
      height: 100,
      warnings: [],
      paragraphs: [
        { id: "p1-b0", text: "Practice improves recall; breaks are helpful." },
      ],
    },
  ],
};
const body = {
  cards: [
    {
      title: "Practice",
      idea: "Practice improves recall.",
      arguments: ["Recall strengthens memory"],
      examples: [],
      caveats: ["Breaks help"],
      sources: ["p1-b0"],
    },
  ],
  categories: ["Learning"],
  gaps: [],
};
const request = (
  path: string[],
  method = "GET",
  data?: unknown,
  origin = "http://localhost",
) =>
  new Request(`http://localhost/api/library/${path.join("/")}`, {
    method,
    headers: { origin, "Content-Type": "application/json" },
    body: data ? JSON.stringify(data) : undefined,
  });
const route = (path: string[], method = "GET", data?: unknown) =>
  (method === "GET" ? GET : POST)(request(path, method, data), {
    params: Promise.resolve({ path }),
  });
async function newRun() {
  const id = randomUUID();
  await db()
    .insert(runs)
    .values({
      id,
      bookId,
      model: "test",
      sourceVersion: "v1",
      promptVersion: "v1",
      pricing: { prompt: 1, completion: 1 },
      estimate: { input: 10, output: 10, cost: 20 },
      total: 1,
    });
  return id;
}
describe.skipIf(!enabled)("isolated PostgreSQL integration", () => {
  beforeAll(async () => {
    process.env.ALLOWED_EMAIL = owner;
    process.env.OPENROUTER_API_KEY = "test";
    process.env.AUTH_SECRET = "test-secret-is-at-least-32-characters";
    mocks.auth.mockResolvedValue({ user: { email: owner } });
    mocks.json.mockResolvedValue(source);
    mocks.get.mockResolvedValue(Buffer.from(JSON.stringify(source.sections)));
    await db().insert(users).values({ id: owner, email: owner });
    await db()
      .insert(books)
      .values({
        id: bookId,
        owner,
        hash: "a".repeat(64),
        title: "Learning",
        format: "pdf",
        key: "test",
        size: 10,
        status: "ready",
        sourceVersion: "v1",
      });
    await db().insert(sourceSections).values({
      bookId,
      id: "p1",
      chapter: "Chapter",
      page: 1,
      width: 100,
      height: 100,
      ordinal: 0,
      rangeStart: 0,
      warnings: [],
    });
    await db()
      .insert(sourceParagraphs)
      .values({
        bookId,
        sectionId: "p1",
        ordinal: 0,
        ...source.sections[0].paragraphs[0],
      });
  });
  afterAll(async () => {
    await db().delete(books).where(eq(books.owner, owner));
    await db().delete(users).where(eq(users.id, owner));
    await connection().end();
    vi.unstubAllGlobals();
  });
  it("requires owner authentication and rejects cross-origin writes", async () => {
    mocks.auth.mockResolvedValueOnce(null);
    expect((await route(["books"])).status).toBe(401);
    const r = await POST(
      request(["books", bookId, "sync"], "POST", [], "https://foreign.invalid"),
      { params: Promise.resolve({ path: ["books", bookId, "sync"] }) },
    );
    expect(r.status).toBe(403);
  });
  it("serves source text from database rows through the authenticated API", async () => {
    const r = await route(["books", bookId, "source"]);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual(source);
    expect(mocks.json).not.toHaveBeenCalled();
  });
  it("replays mutation receipts without duplicating notes", async () => {
    const note = {
      id: randomUUID(),
      kind: "note",
      annotationId: randomUUID(),
      version: "original",
      target: "p1-b0",
      text: "Remember this",
      baseRevision: 0,
      deleted: false,
    };
    for (let n = 0; n < 2; n++)
      expect(
        (await route(["books", bookId, "sync"], "POST", [note])).status,
      ).toBe(200);
    const r = await route(["books", bookId, "sync"]);
    const state = await r.json();
    expect(state.annotations).toHaveLength(1);
    expect(state.annotations[0].revision).toBe(1);
  });
  it("serializes concurrent sync and preserves both note conflicts", async () => {
    const target = randomUUID();
    const make = (text: string) => ({
      id: randomUUID(),
      kind: "note",
      annotationId: target,
      version: "original",
      target: "p1-b0",
      text,
      baseRevision: 0,
      deleted: false,
    });
    await Promise.all([
      route(["books", bookId, "sync"], "POST", [make("one")]),
      route(["books", bookId, "sync"], "POST", [make("two")]),
    ]);
    const state = await (await route(["books", bookId, "sync"])).json();
    expect(
      state.annotations.filter(
        (a: { id: string; conflictOf?: string }) =>
          a.id === target || a.conflictOf === target,
      ),
    ).toHaveLength(2);
  });
  it("records charged invalid output, then retries without losing usage", async () => {
    const id = await newRun();
    await prepareStep(id);
    expect(await prepareStep(id)).toBe(1);
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(
          Response.json({
            id: "invalid",
            usage: { prompt_tokens: 20, completion_tokens: 10, cost: 0.002 },
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    ...body,
                    cards: [{ ...body.cards[0], sources: ["fake"] }],
                  }),
                },
              },
            ],
          }),
        )
        .mockResolvedValueOnce(
          Response.json({
            id: "valid",
            usage: { prompt_tokens: 20, completion_tokens: 30, cost: 0.004 },
            choices: [{ message: { content: JSON.stringify(body) } }],
          }),
        ),
    );
    await expect(generateStep(id, 0)).rejects.toThrow("source outside");
    await generateStep(id, 0);
    const usage = await db()
      .select()
      .from(attempts)
      .where(eq(attempts.runId, id));
    expect(usage).toHaveLength(2);
    expect(usage.map((a) => a.cost).sort()).toEqual(["0.002", "0.004"]);
    await generateStep(id, 0);
    expect(fetch).toHaveBeenCalledTimes(2);
    await publishStep(id);
    const [run] = await db().select().from(runs).where(eq(runs.id, id));
    expect(run.status).toBe("done");
    const response = await route(["books", bookId, "runs", id, "cards"]);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const published = await response.json();
    expect(published[0].cards[0].idea).toBe(body.cards[0].idea);
    expect(
      await db().select().from(resultCards).where(eq(resultCards.runId, id)),
    ).toHaveLength(1);
    expect(mocks.put).not.toHaveBeenCalled();
    expect(mocks.json).not.toHaveBeenCalled();
    const [book] = await db().select().from(books).where(eq(books.id, bookId));
    expect(book.activeVersion).toBeNull();
  });
  it("serializes duplicate generation delivery into one provider request", async () => {
    const id = await newRun();
    await prepareStep(id);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          id: "single",
          choices: [{ message: { content: JSON.stringify(body) } }],
        }),
      ),
    );
    await Promise.all([generateStep(id, 0), generateStep(id, 0)]);
    expect(fetch).toHaveBeenCalledTimes(1);
    const usage = await db()
      .select()
      .from(attempts)
      .where(eq(attempts.runId, id));
    expect(usage).toHaveLength(1);
    expect(usage[0].cost).toBeNull();
    await publishStep(id);
  });
  it("cancellation prevents later sections and keeps existing versions", async () => {
    const id = await newRun();
    await db().update(runs).set({ status: "cancelled" }).where(eq(runs.id, id));
    vi.stubGlobal("fetch", vi.fn());
    expect(await generateStep(id, 0)).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    await publishStep(id);
    const [run] = await db().select().from(runs).where(eq(runs.id, id));
    expect(run.status).toBe("cancelled");
  });
  it("reuses duplicate uploads and finalizes the original exactly once", async () => {
    const payload = { name: "Book.pdf", size: 20, hash: "b".repeat(64) };
    const first = await (await route(["books"], "POST", payload)).json();
    expect(first.book.key).toBe(`books/${first.book.id}/Book.pdf`);
    expect(mocks.upload).toHaveBeenCalledWith(
      first.book.key,
      "application/pdf",
      20,
    );
    const second = await (await route(["books"], "POST", payload)).json();
    expect(first.book.id).toBe(second.book.id);
    for (let n = 0; n < 2; n++)
      expect(
        (await route(["books", first.book.id, "finalize"], "POST")).status,
      ).toBe(200);
    expect((await (await route(["books", first.book.id])).json()).status).toBe(
      "queued",
    );
    expect(
      (await route(["books", first.book.id, "cancel-import"], "POST")).status,
    ).toBe(200);
    expect((await (await route(["books", first.book.id])).json()).status).toBe(
      "cancelled",
    );
    expect(
      (await route(["books", first.book.id, "retry-import"], "POST")).status,
    ).toBe(200);
    expect((await (await route(["books", first.book.id])).json()).status).toBe(
      "queued",
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url, init) => {
        const payload = JSON.parse(init.body);
        if (payload.action === "process") {
          const importedId = payload.bookId;
          await db().insert(sourceSections).values({
            bookId: importedId,
            id: "p1",
            chapter: "Chapter",
            page: 1,
            width: 100,
            height: 100,
            ordinal: 0,
            rangeStart: 0,
            warnings: [],
          });
          await db()
            .insert(sourceParagraphs)
            .values({
              bookId: importedId,
              sectionId: "p1",
              ordinal: 0,
              ...source.sections[0].paragraphs[0],
            });
          await db()
            .insert(extractionBatches)
            .values({ bookId: importedId, start: 0, end: 1, bytes: 100 });
          await db()
            .update(books)
            .set({
              pageCount: 1,
              extractedPages: 1,
              title: "Imported book",
              status: "extracting",
            })
            .where(eq(books.id, importedId));
          return Response.json({ complete: true, extractedPages: 1 });
        }
        return Response.json({
          pageCount: 1,
          title: "Imported book",
          author: "Author",
          toc: [],
        });
      }),
    );
    expect(
      (await route(["books", first.book.id, "process"], "POST")).status,
    ).toBe(200);
    const imported = await (await route(["books", first.book.id])).json();
    expect(imported.status).toBe("ready");
    expect(imported.extractedPages).toBe(1);
    expect(imported.processingLease).toBeNull();
  });
  it("creates a generation from its confirmed pricing snapshot and prevents duplicate starts", async () => {
    const id = randomUUID(),
      token = signQuote({
        bookId,
        model: "confirmed-model",
        sourceVersion: "v1",
        pricing: { prompt: 0.001, completion: 0.002 },
        estimate: { input: 100, output: 100, cost: 0.3 },
        total: 1,
        expires: Date.now() + 60000,
      });
    for (let n = 0; n < 2; n++)
      expect(
        (await route(["books", bookId, "runs"], "POST", { id, token })).status,
      ).toBe(200);
    expect(await db().select().from(runs).where(eq(runs.id, id))).toHaveLength(
      1,
    );
    const [run] = await db().select().from(runs).where(eq(runs.id, id));
    expect(run.model).toBe("confirmed-model");
    expect(run.estimate.cost).toBe(0.3);
  });
  it("finishes pending cards through a normal request and reuses completed sections", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          id: "request-based",
          usage: { prompt_tokens: 10, completion_tokens: 20, cost: 0.01 },
          choices: [{ message: { content: JSON.stringify(body) } }],
        }),
      ),
    );
    const replies = await Promise.all([
      route(["books", bookId, "process"], "POST"),
      route(["books", bookId, "process"], "POST"),
    ]);
    expect(replies.every((r) => r.status === 200)).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
    const history = await (await route(["books", bookId, "runs"])).json();
    expect(
      history.find((run: { model: string }) => run.model === "confirmed-model")
        .status,
    ).toBe("done");
    await processBook(bookId);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [book] = await db().select().from(books).where(eq(books.id, bookId));
    expect(book.processingLease).toBeNull();
  });
  it("waits for live requests and recovers expired leases", async () => {
    await db()
      .update(books)
      .set({
        processingLease: randomUUID(),
        processingLeaseUntil: new Date(Date.now() + 60000),
      })
      .where(eq(books.id, bookId));
    expect(await processBook(bookId)).toEqual({ busy: true });
    await db()
      .update(books)
      .set({ processingLeaseUntil: new Date(0) })
      .where(eq(books.id, bookId));
    expect(await processBook(bookId)).toEqual({ busy: false });
  });
  it("backfills and verifies legacy R2 content before cleanup, and can be rerun", async () => {
    const { migrateContent } =
      await import("../scripts/migrate-r2-content.mjs");
    const id = randomUUID();
    const legacy = {
      ...source,
      warnings: ['A "quote"', "漢字"],
      sections: [
        {
          ...source.sections[0],
          paragraphs: [
            {
              ...source.sections[0].paragraphs[0],
              bbox: [1, 2, 3, 4],
              image: "data:image/png;base64,AAAA",
            },
          ],
        },
      ],
    };
    await db()
      .insert(books)
      .values({
        id,
        owner,
        hash: id,
        title: "Legacy",
        format: "pdf",
        size: 1,
        key: `books/${id}/original.pdf`,
        status: "ready",
        pageCount: 1,
        sourceVersion: "v1",
      });
    const runId = randomUUID();
    await db()
      .insert(runs)
      .values({
        id: runId,
        bookId: id,
        model: "test",
        sourceVersion: "v1",
        promptVersion: "v1",
        pricing: { prompt: 0, completion: 0 },
        estimate: { input: 0, output: 0, cost: 0 },
        total: 1,
        status: "done",
      });
    await db()
      .insert(results)
      .values({
        runId,
        part: 0,
        sectionId: "p1",
        categories: ["Learning"],
        gaps: [],
      });
    await db()
      .insert(resultCards)
      .values({
        runId,
        part: 0,
        ordinal: 0,
        id: "legacy-card",
        ...body.cards[0],
      });
    const { consolidate } = await import("../lib/model");
    const published = consolidate(
      [
        {
          sectionId: "p1",
          categories: ["Learning"],
          gaps: [],
          cards: [{ id: "legacy-card", ...body.cards[0] }],
        },
      ],
      legacy,
    );
    const artifacts = new Map<string, unknown>([
      [`books/${id}/source.json`, legacy],
      [`books/${id}/ranges/0.json`, legacy.sections],
      [`books/${id}/versions/${runId}.json`, []],
    ]);
    const read = async (key: string) => artifacts.get(key) ?? null;
    const remove = vi.fn(async (key: string) => {
      artifacts.delete(key);
    });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      await expect(
        migrateContent(connection(), read, remove, true),
      ).rejects.toThrow("Version verification failed");
      expect(remove).not.toHaveBeenCalled();
      artifacts.set(`books/${id}/versions/${runId}.json`, published);
      await migrateContent(connection(), read, remove);
      expect(remove).not.toHaveBeenCalled();
      expect(await (await route(["books", id, "source"])).json()).toEqual(
        legacy,
      );
      expect(
        await (await route(["books", id, "runs", runId, "cards"])).json(),
      ).toEqual(published);
      await migrateContent(connection(), read, remove, true);
      expect(artifacts.size).toBe(0);
      expect(remove).toHaveBeenCalledTimes(3);
      await migrateContent(connection(), read, remove, true);
      expect(remove).toHaveBeenCalledTimes(3);
    } finally {
      log.mockRestore();
    }
  });
});
