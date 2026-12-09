"use client";
import { useEffect, useMemo, useState } from "react";
import { api, cacheAsset, local } from "@/lib/offline";
import type { Section } from "@/lib/model";
import type { Theme } from "./theme-picker";
import { PdfPage } from "./pdf-page";

export function ImportPdfReader({
  id,
  pageCount,
  initialPage,
  online,
  theme,
  onPage,
}: {
  id: string;
  pageCount: number;
  initialPage: number;
  online: boolean;
  theme: Theme;
  onPage: (page: number) => void;
}) {
  const [page, setPage] = useState(
    Math.max(1, Math.min(pageCount, initialPage || 1)),
  );
  const [blob, setBlob] = useState<Blob>();
  const [error, setError] = useState("");
  useEffect(() => {
    let stopped = false;
    setError("");
    void (async () => {
      const db = await local();
      let file = await db.get("assets", `${id}:original`);
      if (!file && online) {
        const { url } = await api<{ url: string }>(`books/${id}/file`);
        const response = await fetch(url);
        if (!response.ok) throw new Error("Could not load original PDF");
        file = await response.blob();
        if (stopped) return;
        try {
          await cacheAsset(`${id}:original`, file);
        } catch {
          /* Reading can continue in memory when device storage is full. */
        }
      }
      if (!file)
        throw new Error("Connect to download this PDF on this device.");
      if (!stopped) setBlob(file);
    })().catch((error: Error) => {
      if (!stopped) setError(error.message);
    });
    return () => {
      stopped = true;
    };
  }, [id, online]);
  const section = useMemo<Section>(
    () => ({
      id: `p${page}`,
      page,
      chapter: `Page ${page}`,
      width: 0,
      height: 0,
      paragraphs: [],
      warnings: [],
    }),
    [page],
  );
  function turn(next: number) {
    setPage(next);
    onPage(next);
  }
  return (
    <div className="import-pdf-reader">
      <p>
        You can read now. Search and passage tools will be available when
        extraction finishes.
      </p>
      <nav className="actions" aria-label="PDF preview pages">
        <button disabled={page <= 1} onClick={() => turn(page - 1)}>
          Previous page
        </button>
        <span>
          Page {page} of {pageCount}
        </span>
        <button disabled={page >= pageCount} onClick={() => turn(page + 1)}>
          Next page
        </button>
      </nav>
      {error && <p role="alert">{error}</p>}
      {blob ? (
        <PdfPage blob={blob} section={section} theme={theme} />
      ) : (
        !error && <p>Loading PDF…</p>
      )}
    </div>
  );
}
