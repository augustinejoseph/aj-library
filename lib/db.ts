import "../config/load-env.mjs";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
const connections: Partial<
  Record<"app" | "quota", ReturnType<typeof postgres>>
> = {};
export function sql(purpose: "app" | "quota" = "app") {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is missing");
  return (connections[purpose] ??= postgres(process.env.DATABASE_URL, {
    // Quota reservations must commit independently of generation transactions.
    max: purpose === "quota" ? 1 : 5,
    prepare: false,
  }));
}
export function db(purpose: "app" | "quota" = "app") {
  return drizzle(sql(purpose));
}
