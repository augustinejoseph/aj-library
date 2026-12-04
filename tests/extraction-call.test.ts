import { it, expect, vi, afterEach } from "vitest";
import { createHmac } from "node:crypto";
import { extractCall } from "../lib/jobs";
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it("calls the extractor on the product origin and signs with AUTH_SECRET", async () => {
  vi.stubEnv("AUTH_URL", "https://library.example.com");
  vi.stubEnv("AUTH_SECRET", "s".repeat(32));
  vi.stubEnv("EXTRACTOR_URL", "https://ignored.invalid");
  const fetcher = vi.fn(async () => Response.json({ count: 1 }));
  vi.stubGlobal("fetch", fetcher);
  const payload = { action: "range" };
  await expect(extractCall(payload)).resolves.toEqual({ count: 1 });
  const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
  expect(String(url)).toBe("https://library.example.com/api/extract");
  const headers = init.headers as Record<string, string>;
  expect(headers["X-AJ-Signature"]).toBe(
    createHmac("sha256", "s".repeat(32))
      .update(
        `aj-library-extractor:${headers["X-AJ-Time"]}.${JSON.stringify(payload)}`,
      )
      .digest("hex"),
  );
});
