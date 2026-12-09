import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  rows: [] as { status: string }[],
  next: { status: "ready" },
  process: vi.fn(),
  enqueue: vi.fn(),
  selectError: false,
}));
vi.mock("../lib/db", () => ({
  db: () => ({
    select: () => ({
      from: () => ({
        where: async () => {
          if (mocks.selectError) throw new Error("Database unavailable");
          return mocks.rows;
        },
      }),
    }),
  }),
}));
vi.mock("../lib/jobs", () => ({ bookRecord: async () => mocks.next }));
vi.mock("../lib/processing", () => ({ processBook: mocks.process }));
vi.mock("../lib/import-queue", async (original) => ({
  ...(await original<typeof import("../lib/import-queue")>()),
  enqueueImport: mocks.enqueue,
}));
import { POST } from "../app/api/imports/worker/route";
const id = "11111111-1111-4111-8111-111111111111";
function request(auth = true) {
  return new Request("https://library.example.com/api/imports/worker", {
    method: "POST",
    body: JSON.stringify({ bookId: id }),
    headers: auth ? { authorization: `Bearer ${"s".repeat(32)}` } : {},
  });
}
beforeEach(() => {
  vi.stubEnv("IMPORT_WORKER_SECRET", "s".repeat(32));
  mocks.rows = [{ status: "queued" }];
  mocks.next = { status: "ready" };
  mocks.selectError = false;
  mocks.process.mockReset().mockResolvedValue({ busy: false });
  mocks.enqueue.mockReset().mockResolvedValue(true);
});
afterEach(() => vi.unstubAllEnvs());
it("rejects unauthenticated jobs", async () => {
  expect((await POST(request(false))).status).toBe(401);
  expect(mocks.process).not.toHaveBeenCalled();
});
it("acknowledges duplicate deliveries for terminal and deleted books", async () => {
  for (const rows of [
    [],
    [{ status: "ready" }],
    [{ status: "cancelled" }],
    [{ status: "failed" }],
  ]) {
    mocks.rows = rows;
    expect((await POST(request())).status).toBe(200);
  }
  expect(mocks.process).not.toHaveBeenCalled();
});
it("processes imports without starting AI and enqueues unfinished work", async () => {
  mocks.next = { status: "extracting" };
  expect((await POST(request())).status).toBe(200);
  expect(mocks.process).toHaveBeenCalledWith(id, true);
  expect(mocks.enqueue).toHaveBeenCalledWith(id);
});
it("does not enqueue completed jobs", async () => {
  expect((await POST(request())).status).toBe(200);
  expect(mocks.enqueue).not.toHaveBeenCalled();
});
it("requests durable retries for occupied leases, database failures, and failed continuation publication", async () => {
  mocks.process.mockResolvedValueOnce({ busy: true });
  expect((await POST(request())).status).toBe(503);
  mocks.selectError = true;
  expect((await POST(request())).status).toBe(503);
  mocks.selectError = false;
  mocks.next = { status: "extracting" };
  mocks.enqueue.mockRejectedValueOnce(new Error("Queue unavailable"));
  expect((await POST(request())).status).toBe(503);
});
