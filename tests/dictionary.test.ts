import "fake-indexeddb/auto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { normalizeWord, parseDictionary } from "../lib/dictionary";
import { local } from "../lib/offline";

beforeEach(async () => {
  vi.resetModules();
  const db = await local();
  await db.delete("assets", "dictionary:1:English");
  await db.delete("assets", "dictionary:1:Malayalam");
});
afterEach(() => vi.unstubAllGlobals());
it("normalizes punctuation and case without removing language marks", () => {
  expect(normalizeWord(" ‘Practice,’ ")).toBe("practice");
  expect(normalizeWord("മലയാളം")).toBe("മലയാളം");
});
it("rejects malformed dictionaries", () => {
  for (const value of [null, [], {}, { word: 5 }, { word: "" }])
    expect(() => parseDictionary(value)).toThrow();
});
it("downloads once, deduplicates loads, and reuses the device cache after a reload", async () => {
  const fetch = vi.fn(async () => Response.json({ practice: "പരിശീലനം" }));
  vi.stubGlobal("fetch", fetch);
  const dictionary = await import("../lib/dictionary");
  await Promise.all([
    dictionary.loadDictionary("Malayalam"),
    dictionary.loadDictionary("Malayalam"),
  ]);
  expect(await dictionary.lookupWord("Practice,", "Malayalam")).toBe(
    "പരിശീലനം",
  );
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith("/dictionaries/ml.json");
  vi.resetModules();
  const offlineFetch = vi.fn(() => {
    throw new Error("No network allowed");
  });
  vi.stubGlobal("fetch", offlineFetch);
  const reloaded = await import("../lib/dictionary");
  expect(await reloaded.lookupWord("practice", "Malayalam")).toBe("പരിശീലനം");
  expect(await reloaded.lookupWord("unknown", "Malayalam")).toBeUndefined();
  expect(offlineFetch).not.toHaveBeenCalled();
});
it("retries failed downloads and replaces corrupt device caches", async () => {
  await (
    await local()
  ).put("assets", new Blob(["broken"]), "dictionary:1:English");
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response("unavailable", { status: 503 }))
    .mockResolvedValueOnce(Response.json({ practice: "Repeated exercise." }));
  vi.stubGlobal("fetch", fetch);
  const dictionary = await import("../lib/dictionary");
  await expect(dictionary.loadDictionary("English")).rejects.toThrow(
    "Connect once",
  );
  expect(await dictionary.lookupWord("Practice", "English")).toBe(
    "Repeated exercise.",
  );
  expect(fetch).toHaveBeenCalledTimes(2);
});
it.each([
  ["en", 80000],
  ["ml", 50000],
])("hosts a real %s dictionary", (code, minimum) => {
  const dictionary = parseDictionary(
    JSON.parse(readFileSync(`public/dictionaries/${code}.json`, "utf8")),
  );
  expect(Object.keys(dictionary).length).toBeGreaterThan(Number(minimum));
  expect(dictionary.practice).toBeTruthy();
  expect(dictionary.recall).toBeTruthy();
});
