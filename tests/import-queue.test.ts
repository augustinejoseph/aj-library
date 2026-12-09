import { afterEach, expect, it, vi } from "vitest";
import {
  authorizedWorker,
  backgroundImportsEnabled,
  enqueueImport,
  requestImport,
} from "../lib/import-queue";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
function configure() {
  vi.stubEnv("QSTASH_TOKEN", "test-token");
  vi.stubEnv("IMPORT_WORKER_SECRET", "w".repeat(32));
  vi.stubEnv("CRON_SECRET", "c".repeat(32));
  vi.stubEnv("AUTH_URL", "https://library.example.com");
  vi.stubEnv("QSTASH_URL", "https://queue.example.com");
}
it("requires worker and recovery credentials before advertising background completion", async () => {
  configure();
  vi.stubEnv("CRON_SECRET", "");
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  expect(backgroundImportsEnabled()).toBe(false);
  expect(await enqueueImport("book")).toBe(false);
  expect(fetcher).not.toHaveBeenCalled();
});
it("publishes a durable job with retries, sufficient delivery timeout, and worker authentication", async () => {
  configure();
  const fetcher = vi.fn(async () => Response.json({ messageId: "message" }));
  vi.stubGlobal("fetch", fetcher);
  expect(await enqueueImport("book", 5)).toBe(true);
  const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe(
    "https://queue.example.com/v2/publish/https://library.example.com/api/imports/worker",
  );
  expect(init.headers).toMatchObject({
    "Upstash-Forward-Authorization": `Bearer ${"w".repeat(32)}`,
    "Upstash-Retries": "5",
    "Upstash-Flow-Control-Value": "parallelism=1",
    "Upstash-Timeout": "290s",
    "Upstash-Delay": "5s",
  });
  expect(JSON.parse(init.body as string)).toEqual({ bookId: "book" });
});
it("rejects missing and invalid worker authorization", () => {
  configure();
  expect(authorizedWorker(new Request("https://library.example.com"))).toBe(
    false,
  );
  expect(
    authorizedWorker(
      new Request("https://library.example.com", {
        headers: { authorization: "Bearer wrong" },
      }),
    ),
  ).toBe(false);
  expect(
    authorizedWorker(
      new Request("https://library.example.com", {
        headers: { authorization: `Bearer ${"w".repeat(32)}` },
      }),
    ),
  ).toBe(true);
  expect(authorizedWorker(new Request("https://library.example.com"), "")).toBe(
    false,
  );
});
it("keeps upload finalization successful when publication fails so recovery can deliver it", async () => {
  configure();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(null, { status: 503 })),
  );
  vi.spyOn(console, "error").mockImplementation(() => {});
  await expect(enqueueImport("book")).rejects.toThrow("recovery will retry");
  await expect(requestImport("book")).resolves.toBeUndefined();
});
