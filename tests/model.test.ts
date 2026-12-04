import { describe, it, expect } from "vitest";
import {
  consolidate,
  applyMutation,
  initialState,
  validateCards,
  parts,
  validateUpload,
  type Section,
  type Mutation,
} from "../lib/model";
const section: Section = {
  id: "p1",
  page: 1,
  chapter: "Ideas",
  width: 100,
  height: 100,
  warnings: [],
  paragraphs: [{ id: "p1-b1", text: "A useful idea." }],
};
const progress = (
  extra: Partial<Extract<Mutation, { kind: "progress" }>> = {},
): Mutation => ({
  id: crypto.randomUUID(),
  kind: "progress",
  version: "original",
  epoch: "1970-01-01T00:00:00.000Z",
  reset: false,
  location: "p1",
  furthest: 0.1,
  completed: [],
  at: "2026-01-01T00:00:00.000Z",
  finished: false,
  ...extra,
});
describe("reading state", () => {
  it("merges achievements while resuming the latest position", () => {
    let s = applyMutation(
      initialState(),
      progress({
        completed: ["a"],
        furthest: 0.8,
        location: "p8",
        at: "2026-01-03T00:00:00.000Z",
      }),
    );
    s = applyMutation(
      s,
      progress({ completed: ["b"], furthest: 0.3, location: "p3" }),
    );
    expect(s.progress.original.completed).toEqual(["a", "b"]);
    expect(s.progress.original.furthest).toBe(0.8);
    expect(s.progress.original.location).toBe("p8");
  });
  it("explicit reset rejects late progress from an older epoch", () => {
    let s = applyMutation(initialState(), progress({ furthest: 0.8 }));
    s = applyMutation(
      s,
      progress({ reset: true, epoch: "2026-01-04T00:00:00.000Z", furthest: 0 }),
    );
    s = applyMutation(s, progress({ furthest: 1, finished: true }));
    expect(s.progress.original.furthest).toBe(0);
    expect(s.progress.original.finished).toBe(false);
  });
  it("keeps book and version progress separate", () => {
    let s = applyMutation(initialState(), progress());
    s = applyMutation(
      s,
      progress({ version: "version-1", completed: ["card-1"] }),
    );
    expect(s.progress.original.completed).toEqual([]);
    expect(s.progress["version-1"].completed).toEqual(["card-1"]);
  });
  it("preserves both conflicting note edits", () => {
    const id = crypto.randomUUID();
    const m: Mutation = {
      id: crypto.randomUUID(),
      kind: "note",
      annotationId: id,
      target: "p1-b1",
      version: "original",
      text: "first",
      baseRevision: 0,
      deleted: false,
    };
    let s = applyMutation(initialState(), m);
    s = applyMutation(s, { ...m, id: crypto.randomUUID(), text: "other" });
    expect(s.annotations.map((a) => a.text)).toEqual(["first", "other"]);
    expect(s.annotations[1].conflictOf).toBe(id);
  });
  it("rejects annotation identity changes", () => {
    const m: Mutation = {
      id: crypto.randomUUID(),
      kind: "note",
      annotationId: crypto.randomUUID(),
      target: "p1-b1",
      version: "original",
      text: "first",
      baseRevision: 0,
      deleted: false,
    };
    const s = applyMutation(initialState(), m);
    expect(() => applyMutation(s, { ...m, target: "other" })).toThrow();
  });
});
describe("source grounding", () => {
  const card = {
    title: "Idea",
    idea: "Useful",
    arguments: [],
    examples: [],
    caveats: [],
    sources: ["p1-b1"],
  };
  it("accepts linked source IDs and generates stable card IDs", () => {
    expect(
      validateCards({ cards: [card], categories: [], gaps: [] }, section, 0)
        .cards[0].id,
    ).toBe("p1-0-0");
  });
  it("rejects hallucinated source IDs", () => {
    expect(() =>
      validateCards(
        { cards: [{ ...card, sources: ["p999"] }], categories: [], gaps: [] },
        section,
        0,
      ),
    ).toThrow("source outside");
  });
  it("requires a gap when no cards can be produced", () => {
    expect(() =>
      validateCards({ cards: [], categories: [], gaps: [] }, section, 0),
    ).toThrow();
  });
  it("bounds long source passages without losing any text", () => {
    const long = {
      ...section,
      paragraphs: [{ id: "long", text: "x".repeat(50000) }],
    };
    const split = parts(long);
    expect(
      split.every(
        (s) => s.paragraphs.reduce((n, p) => n + p.text.length, 0) <= 16000,
      ),
    ).toBe(true);
    expect(
      split
        .flatMap((s) => s.paragraphs)
        .map((p) => p.text)
        .join(""),
    ).toBe(long.paragraphs[0].text);
  });
});
describe("upload boundary", () => {
  it("validates supported extension and size", () => {
    expect(validateUpload("BOOK.EPUB", 10)).toBe("epub");
    expect(() => validateUpload("book.exe", 10)).toThrow();
    expect(() => validateUpload("book.pdf", 104857601)).toThrow();
    expect(() => validateUpload("book.pdf", 0)).toThrow();
  });
});

it("consolidates repeated chapter ideas without losing references or caveats", () => {
  const card = {
    id: "one",
    title: "Idea",
    idea: "Learn by practice.",
    arguments: ["a"],
    examples: [],
    caveats: [],
    sources: ["p1-b1"],
  };
  const source = {
    version: "v1",
    warnings: [],
    sections: [section, { ...section, id: "p2", page: 2 }],
  };
  const out = consolidate(
    [
      { sectionId: "p1", cards: [card], categories: [], gaps: [] },
      {
        sectionId: "p2",
        cards: [
          {
            ...card,
            id: "two",
            idea: "learn by practice!",
            sources: ["p2-b1"],
            caveats: ["Limits matter"],
          },
        ],
        categories: [],
        gaps: [],
      },
    ],
    source,
  );
  expect(out).toHaveLength(1);
  expect(out[0].cards).toHaveLength(1);
  expect(out[0].cards[0].sources).toEqual(["p1-b1", "p2-b1"]);
  expect(out[0].cards[0].caveats).toEqual(["Limits matter"]);
  expect(out[0].coveredSections).toEqual(["p1", "p2"]);
});

it("merges bookmarks added independently on two devices", () => {
  const m: Mutation = {
    id: crypto.randomUUID(),
    kind: "bookmark",
    annotationId: crypto.randomUUID(),
    target: "p1",
    version: "original",
    text: "",
    baseRevision: 0,
    deleted: false,
  };
  let s = applyMutation(initialState(), m);
  s = applyMutation(s, {
    ...m,
    id: crypto.randomUUID(),
    annotationId: crypto.randomUUID(),
  });
  expect(s.annotations).toHaveLength(1);
});
