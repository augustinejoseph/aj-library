"use client";
import { useEffect, useRef, useState } from "react";
import type { Theme } from "./theme-picker";
import type { Section } from "@/lib/model";
export function PdfPage({
  blob,
  section,
  highlight,
  theme,
}: {
  blob: Blob;
  section: Section;
  highlight?: string;
  theme: Theme;
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    [error, setError] = useState("");
  useEffect(() => {
    let stop = false;
    let task: ReturnType<typeof import("pdfjs-dist").getDocument> | undefined;
    let render:
      ReturnType<import("pdfjs-dist").PDFPageProxy["render"]> | undefined;
    (async () => {
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
      const data = new Uint8Array(await blob.arrayBuffer());
      if (stop) return;
      task = pdfjs.getDocument({ data });
      const doc = await task.promise;
      const page = await doc.getPage(section.page);
      if (stop) return;
      const viewport = page.getViewport({ scale: 1.5 }),
        el = canvas.current;
      if (!el) return;
      el.width = viewport.width;
      el.height = viewport.height;
      const context = el.getContext("2d")!;
      const style = getComputedStyle(el);
      const background = style.getPropertyValue("--paper").trim();
      const foreground = style.getPropertyValue("--ink").trim();
      render = page.render({
        canvas: el,
        canvasContext: context,
        viewport,
        background,
        pageColors: theme === "white" ? undefined : { background, foreground },
      });
      await render.promise;
      const paragraph = section.paragraphs.find((p) => p.id === highlight);
      if (paragraph?.bbox) {
        const [x0, y0, x1, y1] = paragraph.bbox;
        context.fillStyle = "rgba(255,208,55,.35)";
        context.fillRect(x0 * 1.5, y0 * 1.5, (x1 - x0) * 1.5, (y1 - y0) * 1.5);
      }
    })().catch((e) => {
      if (!stop) setError(String(e));
    });
    return () => {
      stop = true;
      render?.cancel();
      void task?.destroy();
    };
  }, [blob, section, highlight, theme]);
  return (
    <div className="pdf-page">
      {error ? (
        <p role="alert">
          PDF preview unavailable: {error}. Use the extracted text or download
          the original.
        </p>
      ) : null}
      <canvas ref={canvas} aria-label={`Original PDF page ${section.page}`} />
    </div>
  );
}
