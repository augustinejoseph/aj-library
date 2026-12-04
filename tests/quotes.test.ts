import { it, expect } from "vitest";
import { readQuote, signQuote, type Quote } from "../lib/quotes";
process.env.AUTH_SECRET = "a".repeat(32);
it("binds model, cost, book, and source to the confirmed estimate", () => {
  const q: Quote = {
    bookId: crypto.randomUUID(),
    model: "model",
    sourceVersion: "source",
    pricing: { prompt: 0.000001, completion: 0.000002 },
    estimate: { input: 100, output: 100, cost: 0.0003 },
    total: 1,
    expires: Date.now() + 60000,
  };
  const token = signQuote(q);
  expect(readQuote(token)).toEqual(q);
  expect(() => readQuote(token + "x")).toThrow();
  const expired = signQuote({ ...q, expires: 0 });
  expect(() => readQuote(expired)).toThrow("expired");
});
