"use client";
import { openDB, type DBSchema } from "idb";
import {
  applyMutation,
  type Mutation,
  type ReadingState,
  type Source,
  type SectionCards,
} from "./model";
import type { Book } from "./schema";
export type CachedBook = Omit<Book, "createdAt"> & {
  createdAt: string;
  source?: Source;
  versions?: Record<string, SectionCards[]>;
  cached?: boolean;
  processing?: boolean;
  backgroundImport?: boolean;
};
interface Local extends DBSchema {
  books: { key: string; value: CachedBook };
  assets: { key: string; value: Blob };
  queue: {
    key: string;
    value: { id: string; bookId: string; mutation: Mutation; order: number };
  };
  meta: { key: string; value: string };
}
export const local = () =>
  openDB<Local>("aj-library", 1, {
    upgrade(db) {
      db.createObjectStore("books", { keyPath: "id" });
      db.createObjectStore("assets");
      db.createObjectStore("queue", { keyPath: "id" });
      db.createObjectStore("meta");
    },
  });
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`/api/library/${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (r.status === 401) {
    await clearPrivate();
    throw new Error("Session expired. Sign in again.");
  }
  const body = await r.json();
  if (!r.ok) throw new Error(body.error || "Request failed");
  return body;
}
export async function clearPrivate() {
  const db = await local();
  const tx = db.transaction(["books", "assets", "queue", "meta"], "readwrite");
  await Promise.all(
    Array.from(tx.objectStoreNames).map((n) => tx.objectStore(n).clear()),
  );
  await tx.done;
  window.dispatchEvent(new Event("aj-library-cleared"));
  if (typeof BroadcastChannel !== "undefined") {
    const channel = new BroadcastChannel("aj-library-auth");
    channel.postMessage("clear");
    channel.close();
  }
}
export async function mergeBooks(remote: CachedBook[], returnAll = true) {
  const db = await local(),
    tx = db.transaction(["books", "queue", "meta"], "readwrite");
  if (!(await tx.objectStore("meta").get("owner"))) {
    await tx.done;
    return [];
  }
  const pending = (await tx.objectStore("queue").getAll()).sort(
    (a, b) => a.order - b.order,
  );
  const updates: CachedBook[] = [];
  for (const book of remote) {
    if (await tx.objectStore("meta").get(`deleted-book:${book.id}`)) continue;
    const old = await tx.objectStore("books").get(book.id);
    let state = book.state;
    for (const entry of pending)
      if (entry.bookId === book.id)
        state = applyMutation(state, entry.mutation);
    const merged = { ...old, ...book, state };
    if (old && old.sourceVersion !== book.sourceVersion) {
      delete merged.source;
      merged.cached = false;
    }
    if (book.activeVersion && !merged.versions?.[book.activeVersion])
      merged.cached = false;
    await tx.objectStore("books").put(merged);
    updates.push(merged);
  }
  const all = returnAll ? await tx.objectStore("books").getAll() : updates;
  await tx.done;
  return all;
}
export async function cacheAsset(key: string, blob: Blob) {
  const db = await local(),
    tx = db.transaction(["assets", "meta"], "readwrite");
  if (await tx.objectStore("meta").get("owner"))
    await tx.objectStore("assets").put(blob, key);
  await tx.done;
}
export async function cacheVersion(
  id: string,
  version: string,
  cards: SectionCards[],
) {
  const db = await local(),
    tx = db.transaction("books", "readwrite");
  const book = await tx.store.get(id);
  if (book)
    await tx.store.put({
      ...book,
      versions: { ...book.versions, [version]: cards },
    });
  await tx.done;
}

export async function saveMutation(bookId: string, mutation: Mutation) {
  const db = await local();
  const tx = db.transaction(["books", "queue", "meta"], "readwrite"),
    book = await tx.objectStore("books").get(bookId);
  if (!book) throw new Error("Book is not cached");
  book.state = applyMutation(book.state, mutation);
  await tx.objectStore("books").put(book);
  const order = Number((await tx.objectStore("meta").get("sequence")) || 0) + 1;
  await tx.objectStore("meta").put(String(order), "sequence");
  await tx
    .objectStore("queue")
    .put({ id: mutation.id, bookId, mutation, order });
  await tx.done;
  return book;
}
let syncing: Promise<void> | undefined;
export function sync() {
  if (syncing) return syncing;
  syncing = syncAll().finally(() => {
    syncing = undefined;
  });
  return syncing;
}
async function syncAll() {
  const db = await local(),
    pending = (await db.getAll("queue")).sort((a, b) => a.order - b.order);
  // Preserve note revision order across reconnects.
  const bookIds = [...new Set(pending.map((q) => q.bookId))];
  for (const bookId of bookIds) {
    const entries = pending.filter((p) => p.bookId === bookId);
    for (let n = 0; n < entries.length; n += 100) {
      const batch = entries.slice(n, n + 100);
      const state = await api<ReadingState>(`books/${bookId}/sync`, {
        method: "POST",
        body: JSON.stringify(batch.map((q) => q.mutation)),
      });
      const tx = db.transaction(["books", "queue"], "readwrite");
      for (const q of batch) await tx.objectStore("queue").delete(q.id);
      const book = await tx.objectStore("books").get(bookId);
      if (book) {
        let merged = state;
        for (const q of (await tx.objectStore("queue").getAll()).sort(
          (a, b) => a.order - b.order,
        ))
          if (q.bookId === bookId) merged = applyMutation(merged, q.mutation);
        await tx.objectStore("books").put({ ...book, state: merged });
      }
      await tx.done;
    }
  }
}
export async function fetchCards(id: string, version: string) {
  return api<SectionCards[]>(`books/${id}/runs/${version}/cards`);
}
export async function fetchSource(id: string) {
  return api<Source>(`books/${id}/source`);
}
export async function cacheBook(
  book: CachedBook,
  onProgress?: (completed: number, label: string) => void,
) {
  const db = await local();
  onProgress?.(0, "Saving book text…");
  let source = book.source;
  if (!source) source = await fetchSource(book.id);
  onProgress?.(1, "Saving idea cards…");
  const versions = { ...book.versions };
  if (book.activeVersion && !versions[book.activeVersion])
    versions[book.activeVersion] = await fetchCards(
      book.id,
      book.activeVersion,
    );
  onProgress?.(2, "Saving original book…");
  if (!(await db.get("assets", `${book.id}:original`))) {
    const { url } = await api<{ url: string }>(`books/${book.id}/file`);
    const r = await fetch(url);
    if (!r.ok) throw new Error("Could not cache original book");
    await cacheAsset(`${book.id}:original`, await r.blob());
  }
  const tx = db.transaction("books", "readwrite"),
    latest = await tx.store.get(book.id);
  if (!latest) throw new Error("Library session ended");
  if (latest.sourceVersion !== book.sourceVersion)
    throw new Error(
      "Book updated while saving. Reopen it to save the latest copy.",
    );
  const saved = {
    ...latest,
    source,
    versions: { ...latest.versions, ...versions },
    cached: true,
  };
  await tx.store.put(saved);
  await tx.done;
  onProgress?.(3, "Saved offline");
  return saved;
}

export async function removeCache(id: string) {
  const db = await local();
  const book = await db.get("books", id);
  if (book) {
    delete book.source;
    delete book.versions;
    book.cached = false;
    await db.put("books", book);
  }
  await db.delete("assets", `${id}:original`);
}

export async function deleteLocalBook(id: string) {
  const database = await local();
  const tx = database.transaction(
    ["books", "assets", "queue", "meta"],
    "readwrite",
  );
  await tx.objectStore("meta").put("true", `deleted-book:${id}`);
  await tx.objectStore("books").delete(id);
  for (const key of await tx.objectStore("assets").getAllKeys())
    if (key.startsWith(`${id}:`)) await tx.objectStore("assets").delete(key);
  for (const entry of await tx.objectStore("queue").getAll())
    if (entry.bookId === id) await tx.objectStore("queue").delete(entry.id);
  await tx.done;
  if (typeof localStorage !== "undefined")
    for (const key of Object.keys(localStorage))
      if (key.startsWith(`reader-page:${id}:`)) localStorage.removeItem(key);
}
