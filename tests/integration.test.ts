import {
  describe,
  it,
  expect,
  vi,
  beforeAll,
  afterAll,
  beforeEach,
} from "vitest";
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
  aiQuota,
  summaries,
} from "../lib/schema";
import { POST, GET } from "../app/api/library/[...path]/route";
import { generateStep, prepareStep, publishStep } from "../lib/generation";
import { processBook } from "../lib/processing";
import { signQuote } from "../lib/quotes";
import { PROMPT_VERSION } from "../lib/ai";
import { AIPaused, groqCompletion } from "../lib/groq";
import { emptyWindow } from "../lib/groq-quota";
import { summarySchema } from "../lib/summaries";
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
      model: "openai/gpt-oss-120b",
      sourceVersion: "v1",
      promptVersion: PROMPT_VERSION,
      pricing: { prompt: 1, completion: 1 },
      estimate: { input: 10, output: 10, cost: 20 },
      total: 1,
    });
  return id;
}
describe.skipIf(!enabled)("isolated PostgreSQL integration", () => {
  beforeAll(async () => {
    process.env.ALLOWED_EMAIL = owner;
    process.env.AUTH_URL = "http://localhost:3004";
    process.env.AI_ENABLED = "true";
    process.env.GROQ_TOKENS_PER_MINUTE = "8000";
    process.env.GROQ_TOKENS_PER_DAY = "200000";
    process.env.GROQ_API_KEY = "test";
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
  beforeEach(async () => {
    await db().delete(aiQuota).where(eq(aiQuota.id, "groq"));
  });
  afterAll(async () => {
    await db().delete(aiQuota).where(eq(aiQuota.id, "groq"));
    await db().delete(books).where(eq(books.owner, owner));
    await db().delete(users).where(eq(users.id, owner));
    await connection().end();
    await connection("quota").end();
    vi.unstubAllGlobals();
  });
  it("reserves shared quota atomically across independent requests and reconciles usage", async () => {
    let finish!: () => void;
    let started!: () => void;
    const inFlight = new Promise<void>((resolve) => {
      started = resolve;
    });
    const release = new Promise<void>((resolve) => {
      finish = resolve;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        started();
        await release;
        return Response.json({
          id: "quota-test",
          usage: { prompt_tokens: 20, completion_tokens: 10 },
          choices: [
            {
              finish_reason: "stop",
              message: {
                content: JSON.stringify({ summary: "A useful summary." }),
              },
            },
          ],
        });
      }),
    );
    const usage = vi.fn();
    const call = () =>
      groqCompletion(
        "openai/gpt-oss-120b",
        "Summarize",
        "Text",
        summarySchema,
        6000,
        usage,
      );
    const first = call();
    await inFlight;
    try {
      await expect(call()).rejects.toBeInstanceOf(AIPaused);
    } finally {
      finish();
    }
    await first;
    expect(fetch).toHaveBeenCalledTimes(1);
    const [quota] = await db()
      .select()
      .from(aiQuota)
      .where(eq(aiQuota.id, "groq"));
    expect(quota.tokens).toBe(30);
    expect(usage).toHaveBeenCalledWith({
      providerId: "quota-test",
      input: 20,
      output: 10,
      cost: "0",
    });
    const request = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
    expect(request.usage).toBeUndefined();
    expect(request.response_format.json_schema.strict).toBe(true);
    expect(request.reasoning_effort).toBe("low");
  });
  it("runs small requests back-to-back and waits for positive but insufficient provider headroom", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json(
          {
            id: "fast-summary",
            usage: { prompt_tokens: 20, completion_tokens: 10 },
            choices: [
              {
                finish_reason: "stop",
                message: {
                  content: JSON.stringify({ summary: "Quick summary." }),
                },
              },
            ],
          },
          {
            headers: {
              "x-ratelimit-remaining-tokens": "7000",
              "x-ratelimit-reset-tokens": "10s",
            },
          },
        ),
      ),
    );
    const call = () =>
      groqCompletion(
        "openai/gpt-oss-120b",
        "Summarize",
        "Text",
        summarySchema,
        1200,
        () => {},
      );
    await expect(call()).resolves.toEqual({ summary: "Quick summary." });
    await expect(call()).resolves.toEqual({ summary: "Quick summary." });
    expect(fetch).toHaveBeenCalledTimes(2);
    const [quota] = await db()
      .select()
      .from(aiQuota)
      .where(eq(aiQuota.id, "groq"));
    expect(quota.tokens).toBe(60);
    expect(quota.window.requests.map((r) => r.tokens)).toEqual([30, 30]);
    await db()
      .update(aiQuota)
      .set({
        window: {
          ...quota.window,
          providerTokens: { remaining: 1000, resetAt: Date.now() + 10000 },
        },
      })
      .where(eq(aiQuota.id, "groq"));
    await expect(call()).rejects.toBeInstanceOf(AIPaused);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("persists provider daily throttling without repeatedly calling Groq", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(null, {
            status: 429,
            headers: { "retry-after": "7200" },
          }),
      ),
    );
    const call = () =>
      groqCompletion(
        "openai/gpt-oss-120b",
        "Summarize",
        "Text",
        summarySchema,
        1200,
        () => {},
      );
    await expect(call()).rejects.toMatchObject({ requested: true });
    const [quota] = await db()
      .select()
      .from(aiQuota)
      .where(eq(aiQuota.id, "groq"));
    expect(quota.nextAt.getTime()).toBeGreaterThan(Date.now() + 7190000);
    expect(quota.tokens).toBe(0);
    await expect(call()).rejects.toMatchObject({ requested: false });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("retains unknown reservations and waits for the local daily budget to reset", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("connection interrupted");
      }),
    );
    const call = () =>
      groqCompletion(
        "openai/gpt-oss-120b",
        "Summarize",
        "Text",
        summarySchema,
        1200,
        () => {},
      );
    await expect(call()).rejects.toThrow("connection interrupted");
    const [reserved] = await db()
      .select()
      .from(aiQuota)
      .where(eq(aiQuota.id, "groq"));
    expect(reserved.tokens).toBeGreaterThan(1200);
    await db()
      .update(aiQuota)
      .set({ tokens: 199000, nextAt: new Date(0) })
      .where(eq(aiQuota.id, "groq"));
    await expect(call()).rejects.toBeInstanceOf(AIPaused);
    expect(fetch).toHaveBeenCalledTimes(1);
    await db()
      .update(aiQuota)
      .set({ dayStart: new Date(Date.now() - 86400001) })
      .where(eq(aiQuota.id, "groq"));
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          choices: [
            {
              finish_reason: "stop",
              message: { content: JSON.stringify({ summary: "Resumed." }) },
            },
          ],
        }),
      ),
    );
    await expect(call()).resolves.toEqual({ summary: "Resumed." });
    const [reset] = await db()
      .select()
      .from(aiQuota)
      .where(eq(aiQuota.id, "groq"));
    expect(reset.tokens).toBe(reserved.tokens);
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
                finish_reason: "stop",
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
            choices: [
              {
                finish_reason: "stop",
                message: { content: JSON.stringify(body) },
              },
            ],
          }),
        ),
    );
    await expect(generateStep(id, 0)).rejects.toThrow("source outside");
    await db()
      .update(aiQuota)
      .set({ nextAt: new Date(0) })
      .where(eq(aiQuota.id, "groq"));
    await generateStep(id, 0);
    const usage = await db()
      .select()
      .from(attempts)
      .where(eq(attempts.runId, id));
    expect(usage).toHaveLength(2);
    expect(
      usage.every(
        (a) =>
          a.taskKey === "cards:0" &&
          a.sectionTitle === "Chapter · card passage 1",
      ),
    ).toBe(true);
    expect(usage.map((a) => a.sectionIds)).toEqual([["p1"], ["p1"]]);
    expect(usage.map((a) => a.cost).sort()).toEqual(["0", "0"]);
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
          choices: [
            {
              finish_reason: "stop",
              message: { content: JSON.stringify(body) },
            },
          ],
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
        model: "openai/gpt-oss-120b",
        promptVersion: PROMPT_VERSION,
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
    expect(run.model).toBe("openai/gpt-oss-120b");
    expect(run.estimate.cost).toBe(0.3);
  });
  it("pauses at quota and resumes cards and summaries through normal requests", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url, options) => {
        const request = JSON.parse(String(options?.body));
        const isSummary = request.max_completion_tokens === 1200;
        return Response.json(
          {
            id: "request-based",
            usage: { prompt_tokens: 10, completion_tokens: 20 },
            choices: [
              {
                finish_reason: "stop",
                message: {
                  content: JSON.stringify(
                    isSummary
                      ? { summary: "Practice helps recall, with breaks." }
                      : body,
                  ),
                },
              },
            ],
          },
          {
            headers: {
              "x-ratelimit-remaining-tokens": "0",
              "x-ratelimit-reset-tokens": "1m",
            },
          },
        );
      }),
    );
    const replies = await Promise.all([
      route(["books", bookId, "process"], "POST"),
      route(["books", bookId, "process"], "POST"),
    ]);
    expect(replies.every((r) => r.status === 200)).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
    const active = (await (await route(["books", bookId, "runs"])).json()).find(
      (r: { status: string }) => r.status === "running",
    );
    expect(active.resumeAt).toBeTruthy();
    const preview = await route(["books", bookId, "runs", active.id, "cards"]);
    expect(preview.status).toBe(200);
    const partialCards = await preview.json();
    expect(partialCards[0].cards.length).toBeGreaterThan(0);
    expect(partialCards[0].bookSummary).toBeUndefined();
    expect(
      (await route(["books", bookId, "runs", active.id, "activate"], "POST"))
        .status,
    ).not.toBe(200);
    for (let i = 0; i < 4; i++) {
      await db()
        .update(aiQuota)
        .set({ nextAt: new Date(0), window: emptyWindow() })
        .where(eq(aiQuota.id, "groq"));
      await db()
        .update(runs)
        .set({ resumeAt: null })
        .where(eq(runs.id, active.id));
      expect((await route(["books", bookId, "process"], "POST")).status).toBe(
        200,
      );
    }
    const [run] = await db().select().from(runs).where(eq(runs.id, active.id));
    expect(run.status).toBe("done");
    expect(fetch).toHaveBeenCalledTimes(3);
    const cards = await (
      await route(["books", bookId, "runs", active.id, "cards"])
    ).json();
    expect(cards[0].summary).toContain("recall");
    expect(cards[0].bookSummary).toContain("recall");
    const recorded = await db()
      .select()
      .from(attempts)
      .where(eq(attempts.runId, active.id));
    expect(recorded.map((a) => a.taskKey).sort()).toEqual([
      "book",
      "cards:0",
      "chapter:0",
    ]);
    expect(recorded.find((a) => a.taskKey === "chapter:0")?.sectionIds).toEqual(
      ["p1"],
    );
    expect(recorded.find((a) => a.taskKey === "book")?.sectionTitle).toBe(
      "Book summary",
    );
  });

  it("reports only the owner's saved-book tokens across retries and versions, even when AI is disabled", async () => {
    const foreignOwner = `foreign-${randomUUID()}@example.com`;
    const ownBook = randomUUID(),
      foreignBook = randomUUID();
    const ownRun = randomUUID(),
      secondRun = randomUUID(),
      foreignRun = randomUUID();
    const baseline = (await (await route(["settings"])).json()).usage;
    await db().insert(users).values({ id: foreignOwner, email: foreignOwner });
    try {
      await db()
        .insert(books)
        .values([
          {
            id: ownBook,
            owner,
            hash: ownBook,
            title: "Usage fixture",
            format: "epub",
            size: 1,
            key: ownBook,
          },
          {
            id: foreignBook,
            owner: foreignOwner,
            hash: foreignBook,
            title: "Private fixture",
            format: "epub",
            size: 1,
            key: foreignBook,
          },
        ]);
      const run = (id: string, bookId: string) => ({
        id,
        bookId,
        model: "openai/gpt-oss-120b",
        sourceVersion: "v1",
        promptVersion: PROMPT_VERSION,
        status: "failed",
        total: 1,
        pricing: { prompt: 0, completion: 0 },
        estimate: { input: 0, output: 0, cost: 0 },
      });
      await db()
        .insert(runs)
        .values([
          run(ownRun, ownBook),
          run(secondRun, bookId),
          run(foreignRun, foreignBook),
        ]);
      await db()
        .insert(attempts)
        .values([
          {
            id: randomUUID(),
            runId: ownRun,
            part: 0,
            taskKey: "cards:0",
            status: "failed",
            input: 100,
            output: 20,
          },
          {
            id: randomUUID(),
            runId: ownRun,
            part: 0,
            taskKey: "cards:0",
            status: "done",
            input: 80,
            output: 40,
          },
          {
            id: randomUUID(),
            runId: secondRun,
            part: 0,
            status: "done",
            input: 10,
            output: 5,
          },
          {
            id: randomUUID(),
            runId: secondRun,
            part: 1,
            status: "failed",
            input: null,
            output: null,
          },
          {
            id: randomUUID(),
            runId: foreignRun,
            part: 0,
            status: "done",
            input: 100000,
            output: 100000,
          },
        ]);
      process.env.AI_ENABLED = "false";
      const response = await route(["settings"]);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      const settings = await response.json();
      expect(settings.aiEnabled).toBe(false);
      expect(settings.usage).toEqual({
        input: baseline.input + 190,
        output: baseline.output + 65,
        total: baseline.total + 255,
        attempts: baseline.attempts + 4,
        unavailable: baseline.unavailable + 1,
      });
      const history = await (await route(["books", ownBook, "runs"])).json();
      expect(history).toHaveLength(1);
      expect(history[0].attempts).toHaveLength(2);
      expect(
        history[0].attempts.every(
          (a: { taskKey: string }) => a.taskKey === "cards:0",
        ),
      ).toBe(true);
    } finally {
      process.env.AI_ENABLED = "true";
      await db().delete(books).where(eq(books.id, foreignBook));
      await db().delete(users).where(eq(users.id, foreignOwner));
    }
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
        model: "openai/gpt-oss-120b",
        sourceVersion: "v1",
        promptVersion: PROMPT_VERSION,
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
