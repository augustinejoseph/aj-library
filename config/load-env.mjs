import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "dotenv";
import { expandAppConfig } from "./expand-env.mjs";

// Match AJ Health: hosted APP_CONFIG or local .env.local; explicit variables win.
/** @param {string} [path] @param {Record<string, string | undefined>} [target] */
export function loadJsonConfig(
  path = process.env.LIBRARY_CONFIG_FILE ||
    resolve(process.cwd(), ".env.local"),
  target = process.env,
) {
  let raw = target.APP_CONFIG;
  if (raw === undefined) {
    let source;
    try {
      source = readFileSync(path, "utf8");
    } catch (error) {
      if (error.code === "ENOENT" && !process.env.LIBRARY_CONFIG_FILE) return;
      throw new Error("Unable to read Library configuration file");
    }
    raw = parse(source).APP_CONFIG;
    if (raw === undefined)
      throw new Error("Library configuration file requires APP_CONFIG");
  }
  expandAppConfig(raw, target);
}
loadJsonConfig();
