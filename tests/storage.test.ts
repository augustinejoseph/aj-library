import { afterEach, expect, it, vi } from "vitest";
import { storage } from "../lib/storage";

afterEach(() => vi.unstubAllEnvs());

it("rejects missing R2 settings before issuing signed URLs", async () => {
  for (const key of [
    "R2_ACCOUNT_ID",
    "R2_ACCESS_KEY_ID",
    "R2_SECRET_ACCESS_KEY",
    "R2_BUCKET",
  ])
    vi.stubEnv(key, " ");
  for (const operation of [
    () => storage.upload("book.pdf", "application/pdf", 100),
    () => storage.read("book.pdf"),
    () => storage.head("book.pdf"),
    () => storage.remove("book.pdf"),
  ])
    await expect(async () => operation()).rejects.toThrow(
      "Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET",
    );
});

it("signs uploads with the configured account and credentials", async () => {
  vi.stubEnv("R2_ACCOUNT_ID", "0123456789abcdef0123456789abcdef");
  vi.stubEnv("R2_ACCESS_KEY_ID", "test-access-key");
  vi.stubEnv("R2_SECRET_ACCESS_KEY", "test-secret-key");
  vi.stubEnv("R2_BUCKET", "aj-library");
  const url = new URL(
    await storage.upload("books/test/original.pdf", "application/pdf", 100),
  );
  expect(url.hostname).toBe(
    "aj-library.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
  );
  expect(url.searchParams.get("X-Amz-Credential")).toMatch(
    /^test-access-key\//,
  );
  expect(url.searchParams.get("X-Amz-Signature")).toBeTruthy();
});
