import { beforeEach, expect, it, vi } from "vitest";
const fixture = vi.hoisted(() => ({
  rows: [] as { id: string; key: string; processingLeaseUntil: Date | null }[],
  remove: vi.fn(),
  erase: vi.fn(),
  transaction: vi.fn(),
}));
vi.mock("../auth", () => ({
  auth: async () => ({ user: { email: "reader@example.com" } }),
  ownerId: (email: string) => email,
}));
vi.mock("../lib/storage", () => ({ storage: { remove: fixture.remove } }));
vi.mock("../lib/db", () => {
  const database = {
    select: () => ({
      from: () => ({
        where: () =>
          Object.assign(Promise.resolve(fixture.rows), {
            for: async () => fixture.rows,
          }),
      }),
    }),
    delete: () => ({ where: fixture.erase }),
    transaction: fixture.transaction,
  };
  fixture.transaction.mockImplementation(async (action) => action(database));
  return { db: () => database, sql: {} };
});
import { DELETE } from "../app/api/library/[...path]/route";
const id = "11111111-1111-4111-8111-111111111111";
function request(origin = "http://localhost") {
  return DELETE(
    new Request(`http://localhost/api/library/books/${id}`, {
      method: "DELETE",
      headers: { origin },
    }),
    { params: Promise.resolve({ path: ["books", id] }) },
  );
}
beforeEach(() => {
  vi.stubEnv("ALLOWED_EMAIL", "reader@example.com");
  fixture.rows = [
    { id, key: `books/${id}/original.epub`, processingLeaseUntil: null },
  ];
  fixture.remove.mockReset().mockResolvedValue({});
  fixture.erase.mockReset().mockResolvedValue({});
  fixture.transaction.mockClear();
});
it("deletes stored files before deleting the owned database record", async () => {
  expect((await request()).status).toBe(200);
  expect(fixture.remove.mock.calls.map(([key]) => key)).toEqual([
    `books/${id}/cover.png`,
    `books/${id}/converted.epub`,
    `books/${id}/original.epub`,
  ]);
  expect(fixture.erase).toHaveBeenCalledOnce();
});
it("does not delete files when ownership lookup fails or the origin is invalid", async () => {
  fixture.rows = [];
  expect((await request()).status).toBe(404);
  expect((await request("https://other.invalid")).status).toBe(403);
  expect(fixture.remove).not.toHaveBeenCalled();
  expect(fixture.erase).not.toHaveBeenCalled();
});
it("keeps the database record if storage removal fails", async () => {
  fixture.remove.mockRejectedValue(new Error("Storage unavailable"));
  expect((await request()).status).toBe(400);
  expect(fixture.erase).not.toHaveBeenCalled();
});
it("refuses deletion while a processing lease is active", async () => {
  fixture.rows[0].processingLeaseUntil = new Date(Date.now() + 60000);
  expect((await request()).status).toBe(400);
  expect(fixture.remove).not.toHaveBeenCalled();
  expect(fixture.erase).not.toHaveBeenCalled();
});
