import { and, asc, inArray, isNull, lt, or } from "drizzle-orm";
import { db } from "@/lib/db";
import { books } from "@/lib/schema";
import {
  authorizedWorker,
  backgroundImportsEnabled,
  enqueueImport,
} from "@/lib/import-queue";

export const runtime = "nodejs";
export const maxDuration = 60;
export async function GET(request: Request) {
  if (!authorizedWorker(request, process.env.CRON_SECRET))
    return new Response(null, { status: 401 });
  if (!backgroundImportsEnabled()) return Response.json({ enabled: false });
  const pending = await db()
    .select({ id: books.id, extractedPages: books.extractedPages })
    .from(books)
    .where(
      and(
        inArray(books.status, ["queued", "extracting", "converting"]),
        or(
          isNull(books.processingLeaseUntil),
          lt(books.processingLeaseUntil, new Date()),
        ),
      ),
    )
    .orderBy(asc(books.createdAt))
    .limit(20);
  const delivered = await Promise.allSettled(
    pending.map((book) =>
      enqueueImport(book.id, 0, `recover-${book.id}-${book.extractedPages}`),
    ),
  );
  const failed = delivered.filter(
    (result) => result.status === "rejected",
  ).length;
  return Response.json(
    { queued: delivered.length - failed, failed },
    { status: failed ? 503 : 200 },
  );
}
