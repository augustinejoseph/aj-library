import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  pending: [{ id: "book", extractedPages: 20 }],
  enqueue: vi.fn(),
}));
vi.mock("../lib/db", () => ({
  db: () => ({
    select: () => ({
      from: () => ({
        where: () => ({
          orderBy: () => ({ limit: async () => mocks.pending }),
        }),
      }),
    }),
  }),
}));
vi.mock("../lib/import-queue", async (original) => ({
  ...(await original<typeof import("../lib/import-queue")>()),
  enqueueImport: mocks.enqueue,
}));
import { GET } from "../app/api/imports/recover/route";
function request(auth = true) {
  return new Request("https://library.example.com/api/imports/recover", {
    headers: auth ? { authorization: `Bearer ${"c".repeat(32)}` } : {},
  });
}
beforeEach(() => {
  vi.stubEnv("CRON_SECRET", "c".repeat(32));
  vi.stubEnv("IMPORT_WORKER_SECRET", "w".repeat(32));
  vi.stubEnv("QSTASH_TOKEN", "queue");
  mocks.enqueue.mockReset().mockResolvedValue(true);
});
afterEach(() => vi.unstubAllEnvs());
it("rejects unauthenticated recovery requests", async () => {
  expect((await GET(request(false))).status).toBe(401);
  expect(mocks.enqueue).not.toHaveBeenCalled();
});
it("recovers unpublished imports and deduplicates repeated scans of the same checkpoint", async () => {
  const response = await GET(request());
  expect(await response.json()).toEqual({ queued: 1, failed: 0 });
  expect(mocks.enqueue).toHaveBeenCalledWith("book", 0, "recover-book-20");
});
it("reports publication failures for recovery on the next scan", async () => {
  mocks.enqueue.mockRejectedValueOnce(new Error("Queue unavailable"));
  const response = await GET(request());
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ queued: 0, failed: 1 });
});
