import { it, expect, vi, afterEach } from "vitest";
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "dotenv";
import { expandAppConfig } from "../config/expand-env.mjs";
import { loadJsonConfig } from "../config/load-env.mjs";
import { requireAI } from "../lib/features";
import { allowed } from "../lib/access";
afterEach(() => vi.unstubAllEnvs());
it("matches Health's JSON format, wrappers, and explicit override precedence", () => {
  const json = JSON.stringify({
    AUTH_SECRET: "private-test",
    ALLOWED_EMAIL: "owner@example.com",
    AI_ENABLED: "false",
  });
  for (const raw of [
    json,
    `'${json}'`,
    `APP_CONFIG='${json}'`,
    `export APP_CONFIG='${json}'`,
    JSON.stringify(json),
  ]) {
    const target: Record<string, string> = { AI_ENABLED: "true" };
    expandAppConfig(raw, target);
    expect(target.ALLOWED_EMAIL).toBe("owner@example.com");
    expect(target.AI_ENABLED).toBe("true");
  }
});
it("loads multiline .env.local-style files for scripts as well as Next", () => {
  const dir = mkdtempSync(join(tmpdir(), "library-config-"));
  try {
    const file = join(dir, ".env.local");
    writeFileSync(
      file,
      `APP_CONFIG='${JSON.stringify({ AUTH_SECRET: "secret", DATABASE_URL: "postgres://local" }, null, 2)}'`,
    );
    const target: Record<string, string> = { AUTH_SECRET: "explicit" };
    loadJsonConfig(file, target);
    expect(target).toMatchObject({
      AUTH_SECRET: "explicit",
      DATABASE_URL: "postgres://local",
    });
  } finally {
    rmSync(dir, { recursive: true });
  }
});
it("falls back to .env and prefers .env.local when present", () => {
  const dir = mkdtempSync(join(tmpdir(), "library-config-"));
  const cwd = vi.spyOn(process, "cwd").mockReturnValue(dir);
  try {
    writeFileSync(
      join(dir, ".env"),
      `APP_CONFIG='{"DATABASE_URL":"postgres://env"}'`,
    );
    const target = {};
    loadJsonConfig(undefined, target);
    expect(target).toEqual({ DATABASE_URL: "postgres://env" });
    writeFileSync(
      join(dir, ".env.local"),
      `APP_CONFIG='{"DATABASE_URL":"postgres://local"}'`,
    );
    const local = {};
    loadJsonConfig(undefined, local);
    expect(local).toEqual({ DATABASE_URL: "postgres://local" });
  } finally {
    cwd.mockRestore();
    rmSync(dir, { recursive: true });
  }
});
it("rejects malformed and nested config without disclosing secrets", () => {
  for (const raw of [
    '{"AUTH_SECRET":"private-test",}',
    "[]",
    "null",
    '{"APP_CONFIG":"nested"}',
    '{"AI_ENABLED":false}',
  ])
    expect(() => expandAppConfig(raw, {})).toThrow();
  try {
    expandAppConfig('{"AUTH_SECRET":"private-test",}', {});
  } catch (error) {
    expect(String(error)).not.toContain("private-test");
  }
});
it("uses ALLOWED_EMAIL and removes obsolete configuration", () => {
  const env = parse(readFileSync(".env.example", "utf8"));
  expect(Object.keys(env)).toEqual(["APP_CONFIG"]);
  const config = JSON.parse(env.APP_CONFIG);
  for (const key of [
    "DATABASE_URL",
    "AUTH_SECRET",
    "AUTH_URL",
    "NEXT_PUBLIC_APP_URL",
    "ALLOWED_EMAIL",
    "AUTH_GOOGLE_ID",
    "AUTH_GOOGLE_SECRET",
    "OPENROUTER_API_KEY",
    "OPENROUTER_MODEL",
    "AI_ENABLED",
  ])
    expect(config).toHaveProperty(key);
  for (const key of [
    "AUTH_OWNER_EMAIL",
    "APP_URL",
    "EXTRACTOR_URL",
    "EXTRACTOR_SECRET",
  ])
    expect(config).not.toHaveProperty(key);
});
it("honors Health's AI_ENABLED switch", () => {
  vi.stubEnv("AI_ENABLED", "false");
  expect(() => requireAI()).toThrow("disabled");
  vi.stubEnv("AI_ENABLED", "true");
  expect(() => requireAI()).not.toThrow();
});
it("restricts access to ALLOWED_EMAIL", () => {
  vi.stubEnv("ALLOWED_EMAIL", " Owner@Example.com ");
  expect(allowed("owner@example.com")).toBe(true);
  expect(allowed("other@example.com")).toBe(false);
  expect(allowed(undefined)).toBe(false);
  vi.stubEnv("ALLOWED_EMAIL", "");
  expect(allowed("owner@example.com")).toBe(false);
});
