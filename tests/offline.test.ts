import "fake-indexeddb/auto";
import { beforeEach, it, expect, vi } from "vitest";
import {
  local,
  saveMutation,
  sync,
  clearPrivate,
  mergeBooks,
  type CachedBook,
} from "../lib/offline";
import { applyMutation, initialState, type Mutation } from "../lib/model";
const book = {
  id: "book",
  state: initialState(),
  title: "Book",
  categories: [],
} as unknown as CachedBook;
beforeEach(async () => {
  vi.stubGlobal("window", new EventTarget());
  await clearPrivate();
  const db = await local();
  await db.put("meta", "owner@example.com", "owner");
  await db.put("books", book);
});
it("syncs consecutive offline edits in insertion order, not UUID order", async () => {
  const id = crypto.randomUUID(),
    first: Mutation = {
      id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
      kind: "note",
      annotationId: id,
      target: "p1",
      version: "original",
      text: "First",
      baseRevision: 0,
      deleted: false,
    };
  await saveMutation(book.id, first);
  await saveMutation(book.id, {
    ...first,
    id: "00000000-0000-4000-8000-000000000000",
    text: "Second",
    baseRevision: 1,
  });
  let remote = initialState();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url, init) => {
      for (const mutation of JSON.parse(init.body))
        remote = applyMutation(remote, mutation);
      return Response.json(remote);
    }),
  );
  await sync();
  expect(remote.annotations).toHaveLength(1);
  expect(remote.annotations[0].text).toBe("Second");
  expect(await (await local()).count("queue")).toBe(0);
});
it("keeps queued offline changes when merging a remote library", async () => {
  const m: Mutation = {
    id: crypto.randomUUID(),
    kind: "progress",
    version: "original",
    epoch: "1970-01-01T00:00:00.000Z",
    reset: false,
    completed: [],
    furthest: 0.8,
    location: "p8",
    at: new Date().toISOString(),
    finished: false,
  };
  await saveMutation(book.id, m);
  const rows = await mergeBooks([book]);
  expect(rows[0].state.progress.original.furthest).toBe(0.8);
});
it("clears all private stores and prevents in-flight remote refresh from restoring them", async () => {
  await (await local()).put("assets", new Blob(["private"]), "original");
  await clearPrivate();
  expect(await mergeBooks([book])).toEqual([]);
  const db = await local();
  expect(await db.count("books")).toBe(0);
  expect(await db.count("assets")).toBe(0);
  expect(await db.count("queue")).toBe(0);
  expect(await db.get("meta", "owner")).toBeUndefined();
});

it("saves every section, active cards, and the original before marking a book offline", async () => {
  const { cacheBook } = await import("../lib/offline");
  const full = { ...book, sourceVersion: "source-1", activeVersion: "cards-1" };
  await (await local()).put("books", full);
  const source = {
    version: "source-1",
    sections: [{ id: "p1" }, { id: "p2" }],
  };
  const cards = [{ sectionId: "p2", cards: [] }];
  const fetcher = vi.fn(async (url: string) => {
    if (url.endsWith("/source")) return Response.json(source);
    if (url.endsWith("/cards")) return Response.json(cards);
    if (url.endsWith("/file"))
      return Response.json({ url: "https://example.com/book" });
    return new Response("whole original");
  });
  vi.stubGlobal("fetch", fetcher);
  const progress = vi.fn();
  const saved = await cacheBook(full, progress);
  expect(saved.cached).toBe(true);
  expect(saved.source).toEqual(source);
  expect(saved.versions?.["cards-1"]).toEqual(cards);
  expect(
    await (await (await local()).get("assets", "book:original"))!.text(),
  ).toBe("whole original");
  expect(progress.mock.calls.map((call) => call[0])).toEqual([0, 1, 2, 3]);
  fetcher.mockClear();
  await cacheBook(saved);
  expect(fetcher).not.toHaveBeenCalled();
});

it("does not mark an incomplete download offline and invalidates updated source content", async () => {
  const { cacheBook } = await import("../lib/offline");
  const full = {
    ...book,
    sourceVersion: "old",
    source: { version: "old", sections: [], warnings: [] },
  };
  await (await local()).put("books", full);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url.endsWith("/file")
        ? Response.json({ url: "https://example.com/book" })
        : new Response("failed", { status: 503 }),
    ),
  );
  await expect(cacheBook(full)).rejects.toThrow(
    "Could not cache original book",
  );
  expect((await (await local()).get("books", "book"))?.cached).not.toBe(true);
  const [updated] = await mergeBooks([{ ...book, sourceVersion: "new" }]);
  expect(updated.cached).toBe(false);
  expect(updated.source).toBeUndefined();
});

it("deleting a book removes its private cache and queued edits without touching another book", async () => {
  const { deleteLocalBook } = await import("../lib/offline");
  const database = await local();
  await database.put("books", { ...book, id: "other" });
  await database.put("assets", new Blob(["cover"]), "book:cover");
  await database.put("assets", new Blob(["original"]), "book:original");
  await database.put("assets", new Blob(["keep"]), "other:cover");
  await saveMutation(book.id, {
    id: crypto.randomUUID(),
    kind: "bookmark",
    annotationId: crypto.randomUUID(),
    version: "original",
    target: "book",
    text: "Book",
    baseRevision: 0,
    deleted: false,
  });
  await deleteLocalBook(book.id);
  expect(await database.get("books", book.id)).toBeUndefined();
  expect(await database.getAllKeys("assets")).toEqual(["other:cover"]);
  expect(await database.count("queue")).toBe(0);
  expect(await database.get("books", "other")).toBeDefined();
  await mergeBooks([book]);
  expect(await database.get("books", book.id)).toBeUndefined();
});

it("reuses the uploaded original instead of downloading it during offline caching", async () => {
  const { cacheAsset, cacheBook } = await import("../lib/offline");
  const original = new Blob(["uploaded original"]);
  await cacheAsset(`${book.id}:original`, original);
  const source = { version: "v1", sections: [], warnings: [] };
  const fetcher = vi.fn(async () => {
    throw new Error("Original must not be downloaded");
  });
  vi.stubGlobal("fetch", fetcher);
  const saved = await cacheBook({ ...book, source });
  expect(saved.cached).toBe(true);
  expect(fetcher).not.toHaveBeenCalled();
  expect(
    await (await local()).get("assets", `${book.id}:original`),
  ).toBeDefined();
});

it("merges active-book updates without returning every cached book", async () => {
  const db = await local();
  await db.put("books", { ...book, id: "other", title: "Other book" });
  const updated = await mergeBooks(
    [{ ...book, title: "Updated title" }],
    false,
  );
  expect(updated.map((entry) => entry.id)).toEqual([book.id]);
  expect(updated[0].title).toBe("Updated title");
  expect((await db.get("books", "other"))?.title).toBe("Other book");
});
