import { Suspense } from "react";
import { LibraryApp } from "@/components/library-app";
export default function LibraryLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <Suspense
        fallback={<main className="welcome">Opening your library…</main>}
      >
        <LibraryApp />
      </Suspense>
      {children}
    </>
  );
}
