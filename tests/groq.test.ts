import { afterEach, describe, expect, it, vi } from "vitest";
import {
  tasks,
  systemPrompt,
  prompt,
  MAX_INPUT_BYTES,
  inputTokens,
  MAX_OUTPUT_TOKENS,
  models,
} from "../lib/ai";
import { retryTime, resetMilliseconds } from "../lib/groq";
import { summaryPlan, summaryPrompt } from "../lib/summaries";
import {
  consolidate,
  validateCards,
  type Source,
  type SectionCards,
} from "../lib/model";

afterEach(() => vi.unstubAllEnvs());
const section = (id: string, chapter = "Chapter", text = "A useful idea.") => ({
  id,
  chapter,
  page: 1,
  width: 100,
  height: 100,
  warnings: [],
  paragraphs: [{ id: `${id}-p1`, text }],
});
describe("Groq batching and quota headers", () => {
  it("combines small passages within chapters and preserves every paragraph link", () => {
    const source: Source = {
      version: "v1",
      warnings: [],
      sections: [section("a"), section("b"), section("c", "Other")],
    };
    const work = tasks(source);
    expect(work).toHaveLength(2);
    expect(work[0].coveredSections).toEqual(["a", "b"]);
    const validated = validateCards(
      {
        cards: [
          {
            title: "Idea",
            idea: "Idea",
            arguments: [],
            examples: [],
            caveats: [],
            sources: ["b-p1"],
          },
        ],
        categories: [],
        gaps: [],
      },
      work[0],
      0,
    );
    expect(consolidate([validated], source)[0].coveredSections).toEqual([
      "a",
      "b",
    ]);
    expect(() =>
      validateCards(
        { ...validated, cards: [{ ...validated.cards[0], sources: ["c-p1"] }] },
        work[0],
        0,
      ),
    ).toThrow("source outside");
    expect(tasks(source, "chapter-cards-v1")).toHaveLength(3);
  });
  it("bounds serialized multilingual and escaped text without losing source content", () => {
    const text = '🙂漢字\n\u0001"\\'.repeat(2000);
    const source: Source = {
      version: "v1",
      warnings: [],
      sections: [section("a", "Chapter", text)],
    };
    const work = tasks(source);
    expect(work.length).toBeGreaterThan(1);
    expect(
      work
        .flatMap((s) => s.paragraphs)
        .map((p) => p.text)
        .join(""),
    ).toBe(text);
    for (const task of work) {
      expect(
        Buffer.byteLength(systemPrompt + prompt(task)),
      ).toBeLessThanOrEqual(MAX_INPUT_BYTES);
      expect(
        inputTokens(systemPrompt, prompt(task)) + MAX_OUTPUT_TOKENS,
      ).toBeLessThanOrEqual(8000);
    }
  });
  it("honors long daily resets, fractional durations, and Retry-After dates", () => {
    expect(resetMilliseconds("2m59.56s")).toBe(179560);
    expect(resetMilliseconds("1h2m3s4ms")).toBe(3723004);
    expect(resetMilliseconds("oops")).toBe(0);
    const now = Date.parse("2026-12-09T10:00:00Z");
    const headers = new Headers({
      "retry-after": "90",
      "x-ratelimit-remaining-requests": "0",
      "x-ratelimit-reset-requests": "12h",
    });
    expect(retryTime(headers, 429, now).getTime()).toBe(now + 12 * 3600000);
    expect(
      retryTime(
        new Headers({ "retry-after": "Wed, 09 Dec 2026 10:02:00 GMT" }),
        429,
        now,
      ).getTime(),
    ).toBe(now + 120000);
    expect(retryTime(new Headers(), 429, now).getTime()).toBe(now + 65000);
  });
  it("offers only supported Groq models without a catalog API request", async () => {
    vi.stubEnv("AI_ENABLED", "true");
    expect((await models()).map((m) => m.id)).toEqual([
      "openai/gpt-oss-120b",
      "openai/gpt-oss-20b",
    ]);
  });
});
it("reduces all saved cards into bounded cached chapter and book summaries", () => {
  const groups: SectionCards[] = [
    {
      sectionId: "a",
      categories: [],
      gaps: ["A missing diagram"],
      cards: Array.from({ length: 50 }, (_, i) => ({
        id: `c${i}`,
        title: `Idea ${i}`,
        idea: `Distinct idea ${i}. ` + "Details. ".repeat(60),
        arguments: [],
        examples: [],
        caveats: ["A qualification"],
        sources: ["a-p1"],
      })),
    },
    { sectionId: "b", categories: [], gaps: [], cards: [] },
  ];
  const saved = new Map<string, string>();
  let requests = 0;
  let allInputs = "";
  for (;;) {
    const task = summaryPlan(groups, saved);
    if (!task) break;
    expect(Buffer.byteLength(summaryPrompt(task.texts))).toBeLessThanOrEqual(
      5500,
    );
    allInputs += task.texts.join(" ");
    expect(saved.has(task.key)).toBe(false);
    saved.set(task.key, `Cached summary for ${task.key}.`);
    expect(++requests).toBeLessThan(100);
  }
  expect(allInputs).toContain("Distinct idea 49");
  expect(allInputs).toContain("A missing diagram");
  expect(saved.has("chapter:0")).toBe(true);
  expect(saved.has("chapter:1")).toBe(true);
  expect(saved.has("book")).toBe(true);
  expect(summaryPlan(groups, saved)).toBeUndefined();
});
