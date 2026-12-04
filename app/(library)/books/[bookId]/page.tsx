import { redirect } from "next/navigation";
import { bookPath } from "@/lib/routes";
export default async function Book({
  params,
}: {
  params: Promise<{ bookId: string }>;
}) {
  redirect(bookPath((await params).bookId));
}
