import { describe, expect, it } from "vitest";
import { highlightRanges } from "../lib/reader-preferences";
import { applyMutation, initialState, mutationSchema } from "../lib/model";

describe("reader highlights", () => {
  it("merges overlapping selections and ignores stale or malformed ranges", () => {
    const text = "hello world";
    expect(
      highlightRanges(text, [
        JSON.stringify({ start: 0, end: 5, text: "hello" }),
        JSON.stringify({ start: 3, end: 11, text: "lo world" }),
        JSON.stringify({ start: 0, end: 5, text: "stale" }),
        "broken",
      ]),
    ).toEqual([{ start: 0, end: 11 }]);
  });
  it("saves and deletes a highlight through the annotation mutation path", () => {
    const mutation = mutationSchema.parse({
      id: crypto.randomUUID(),
      kind: "highlight",
      annotationId: crypto.randomUUID(),
      target: "p1",
      version: "original",
      text: JSON.stringify({ start: 0, end: 5, text: "hello" }),
      baseRevision: 0,
    });
    if (mutation.kind !== "highlight")
      throw new Error("Expected highlight mutation");
    const saved = applyMutation(initialState(), mutation);
    expect(saved.annotations[0].kind).toBe("highlight");
    expect(saved.annotations[0].text).toBe(mutation.text);
    const deleted = applyMutation(saved, {
      ...mutation,
      id: crypto.randomUUID(),
      baseRevision: saved.annotations[0].revision,
      deleted: true,
    });
    expect(deleted.annotations[0].deleted).toBe(true);
  });
});
