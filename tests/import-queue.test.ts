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

it("creates one stable QStash recovery schedule using the existing recovery authorization", async () => {
  configure();
  vi.stubEnv("VERCEL_AUTOMATION_BYPASS_SECRET", "bypass");
  const fetcher = vi.fn(async () => Response.json({ scheduleId: "schedule" }));
  vi.stubGlobal("fetch", fetcher);
  const { ensureImportRecoverySchedule } = await import("../lib/import-queue");
  await ensureImportRecoverySchedule();
  await ensureImportRecoverySchedule();
  const calls = fetcher.mock.calls as unknown as [string, RequestInit][];
  expect(calls[0][0]).toBe(
    "https://queue.example.com/v2/schedules/https://library.example.com/api/imports/recover",
  );
  expect(calls[0][1].headers).toMatchObject({
    "Upstash-Cron": "* * * * *",
    "Upstash-Method": "GET",
    "Upstash-Forward-Authorization": `Bearer ${"c".repeat(32)}`,
    "Upstash-Forward-x-vercel-protection-bypass": "bypass",
  });
  expect(calls[0][1].headers).toEqual(calls[1][1].headers);
});

it("still publishes the import when recovery schedule registration fails", async () => {
  configure();
  const fetcher = vi.fn(
    async (url: string) =>
      new Response(null, { status: url.includes("/schedules/") ? 503 : 200 }),
  );
  vi.stubGlobal("fetch", fetcher);
  vi.spyOn(console, "error").mockImplementation(() => {});
  await expect(requestImport("book")).resolves.toBeUndefined();
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(fetcher.mock.calls.some(([url]) => url.includes("/publish/"))).toBe(
    true,
  );
});

it("keeps Vercel cron configuration compatible with Hobby accounts", async () => {
  const { readFileSync } = await import("node:fs");
  const config = JSON.parse(readFileSync("vercel.json", "utf8"));
  expect(config.crons).toEqual([
    { path: "/api/imports/recover", schedule: "0 0 * * *" },
  ]);
});
