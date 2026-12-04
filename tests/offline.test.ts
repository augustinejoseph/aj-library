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
