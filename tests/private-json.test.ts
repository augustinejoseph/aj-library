import { expect, it } from "vitest";
import { privateJson } from "../lib/private-json";
it("streams large private content without corrupting Unicode at chunk boundaries", async () => {
  const value = { text: "x".repeat(16374) + "📚" + "漢字".repeat(50000) };
  const response = privateJson(value);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual(value);
});
