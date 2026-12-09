import { expect, it } from "vitest";
import {
  sectionTokenUsage,
  tokenUsage,
  type TokenAttempt,
} from "../lib/token-usage";

it("counts reported input/output separately and flags unknown usage without estimating it", () => {
  expect(tokenUsage([])).toEqual({
    input: 0,
    output: 0,
    total: 0,
    attempts: 0,
    unavailable: 0,
  });
  expect(
    tokenUsage([
      { input: 100, output: 30 },
      { input: 20, output: null },
      { input: null, output: null },
      { input: 0, output: 0 },
    ]),
  ).toEqual({
    input: 120,
    output: 30,
    total: 150,
    attempts: 4,
    unavailable: 2,
  });
});
it("combines retries once per task without duplicating tokens for batched sections", () => {
  const attempts: TokenAttempt[] = [
    {
      part: 0,
      taskKey: "cards:0",
      sectionTitle: "Chapter · card passage 1",
      sectionIds: ["p1", "p2"],
      input: 100,
      output: 20,
    },
    {
      part: 0,
      taskKey: "cards:0",
      sectionTitle: "Chapter · card passage 1",
      sectionIds: ["p1", "p2"],
      input: 80,
      output: 40,
    },
    {
      part: 1,
      taskKey: "chapter:0/0",
      sectionTitle: "Chapter summary",
      input: 20,
      output: 10,
    },
    // Summary task keys remain distinct even if a failed attempt shares the same part number.
    {
      part: 1,
      taskKey: "chapter:0",
      sectionTitle: "Chapter summary",
      input: 15,
      output: 10,
    },
    {
      part: 2,
      taskKey: "book",
      sectionTitle: "Book summary",
      input: null,
      output: null,
    },
  ];
  const sections = sectionTokenUsage(attempts, 1);
  expect(sections).toHaveLength(4);
  expect(sections[0].usage).toEqual({
    input: 180,
    output: 60,
    total: 240,
    attempts: 2,
    unavailable: 0,
  });
  expect(sections[0].sectionIds).toEqual(["p1", "p2"]);
  expect(sections[3].usage.unavailable).toBe(1);
  expect(sections.reduce((n, s) => n + s.usage.total, 0)).toBe(
    tokenUsage(attempts).total,
  );
});
it("keeps earlier card and summary attempts visible when task labels are unavailable", () => {
  const sections = sectionTokenUsage(
    [
      { part: 0, input: 5, output: 2 },
      { part: 1, input: 3, output: 1 },
    ],
    1,
  );
  expect(sections.map((s) => s.title)).toEqual([
    "Card passage 1",
    "Earlier summary step 1",
  ]);
});
