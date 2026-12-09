import "../config/load-env.mjs";
import { timingSafeEqual } from "node:crypto";

export function backgroundImportsEnabled() {
  return !!(
    process.env.QSTASH_TOKEN &&
    (process.env.CRON_SECRET?.length || 0) >= 32 &&
    process.env.IMPORT_WORKER_SECRET?.length &&
    process.env.IMPORT_WORKER_SECRET.length >= 32
  );
}

export function authorizedWorker(
  request: Request,
  secret = process.env.IMPORT_WORKER_SECRET,
) {
  if (!secret || secret.length < 32) return false;
  const actual = Buffer.from(request.headers.get("authorization") || "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export async function enqueueImport(
  bookId: string,
  delay = 0,
  deduplicationId?: string,
) {
  if (!backgroundImportsEnabled()) return false;
  const origin = process.env.AUTH_URL || process.env.NEXT_PUBLIC_APP_URL;
  if (!origin) throw new Error("AUTH_URL is required for background imports");
  const destination = new URL("/api/imports/worker", origin).toString();
  const response = await fetch(
    `${process.env.QSTASH_URL || "https://qstash.upstash.io"}/v2/publish/${destination}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.QSTASH_TOKEN}`,
        "Content-Type": "application/json",
        "Upstash-Forward-Authorization": `Bearer ${process.env.IMPORT_WORKER_SECRET}`,
        "Upstash-Retries": "5",
        "Upstash-Flow-Control-Key": `library-imports-${new URL(origin).host}`,
        "Upstash-Flow-Control-Value": "parallelism=1",
        "Upstash-Timeout": "290s",
        "Upstash-Delay": `${delay}s`,
        ...(deduplicationId
          ? { "Upstash-Deduplication-Id": deduplicationId }
          : {}),
        ...(process.env.VERCEL_AUTOMATION_BYPASS_SECRET
          ? {
              "Upstash-Forward-x-vercel-protection-bypass":
                process.env.VERCEL_AUTOMATION_BYPASS_SECRET,
            }
          : {}),
      },
      body: JSON.stringify({ bookId }),
      signal: AbortSignal.timeout(10000),
    },
  );
  if (!response.ok)
    throw new Error("Could not deliver import job; recovery will retry");
  return true;
}

// The queued book row is the durable intent. Cron recovers failed publications.
export async function requestImport(bookId: string) {
  try {
    await enqueueImport(bookId);
  } catch {
    console.error(JSON.stringify({ event: "import_enqueue_failed", bookId }));
  }
}
