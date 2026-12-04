import { redirect } from "next/navigation";
import { bookViews, type BookViewName } from "@/lib/routes";
export default async function BookPage({
  params,
}: {
  params: Promise<{ bookId: string; view: string }>;
}) {
  const { bookId, view } = await params;
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      bookId,
    )
  )
    redirect("/");
  if (!bookViews.includes(view as BookViewName))
    redirect(`/books/${encodeURIComponent(bookId)}/read`);
  return null;
}
