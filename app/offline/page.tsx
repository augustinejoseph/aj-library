import { Suspense } from "react";
import { LibraryApp } from "@/components/library-app";
export default function Offline() {
  return (
    <Suspense
      fallback={<main className="welcome">Opening saved library…</main>}
    >
      <LibraryApp />
    </Suspense>
  );
}
