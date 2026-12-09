import { z } from "zod";
import { authorizedWorker, enqueueImport } from "@/lib/import-queue";
import { processBook } from "@/lib/processing";
import { bookRecord } from "@/lib/jobs";
import { db } from "@/lib/db";
import { books } from "@/lib/schema";
import { eq } from "drizzle-orm";

export const runtime = "nodejs";
export const maxDuration = 300;
export async function POST(request: Request) {
  if (!authorizedWorker(request)) return new Response(null, { status: 401 });
  const payload = z
    .object({ bookId: z.string().uuid() })
    .safeParse(await request.json().catch(() => null));
  if (!payload.success) return new Response(null, { status: 400 });
  const { bookId } = payload.data;
  try {
    // Deleted books and terminal jobs are harmless duplicate deliveries.
    const [book] = await db().select().from(books).where(eq(books.id, bookId));
    if (!book) return Response.json({ done: true });
    if (!["queued", "extracting", "converting"].includes(book.status))
      return Response.json({ done: true });
    const result = await processBook(bookId, true);
    if (result.busy) return new Response(null, { status: 503 });
    const latest = await bookRecord(bookId);
    if (["queued", "extracting", "converting"].includes(latest.status))
      await enqueueImport(bookId);
    return Response.json({ done: latest.status === "ready" });
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "import_worker_failed",
        bookId,
        errorType: error instanceof Error ? error.name : "Unknown",
      }),
    );
    // Non-2xx responses trigger QStash's durable retry policy.
    return Response.json(
      { error: "Import interrupted; retry scheduled" },
      { status: 503 },
    );
  }
}
