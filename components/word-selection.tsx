"use client";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Highlighter, X } from "lucide-react";
import { lookupWord, loadDictionary } from "@/lib/dictionary";
import {
  definitionLanguages,
  type DefinitionLanguage,
} from "@/lib/definition-languages";
import { selectedPassages, type SelectedPassage } from "@/lib/reader-selection";
import { haptic, useReaderPreference } from "@/lib/reader-preferences";

export function WordSelection({
  location,
  onHighlight,
}: {
  location: string;
  onHighlight: (target: string, text: string) => Promise<void>;
}) {
  const panelId = useId();
  const anchor = useRef<HTMLSpanElement>(null);
  const popup = useRef<HTMLElement>(null);
  const selecting = useRef(false);
  const nativeSelection = useRef("");
  const selectionKey = useRef("");
  const [selected, setSelected] = useState<{
    text: string;
    passages: SelectedPassage[];
  }>();
  const [definitions, setDefinitions] = useState<
    Partial<Record<DefinitionLanguage, string>>
  >({});
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preference] = useReaderPreference("definition-language", "English");
  const preferred = preference === "Malayalam" ? "Malayalam" : "English";
  const [manualLanguage, setManualLanguage] = useState<DefinitionLanguage>();
  const language =
    manualLanguage && definitions[manualLanguage]
      ? manualLanguage
      : definitions[preferred]
        ? preferred
        : definitionLanguages.find((option) => definitions[option]) ||
          preferred;
  const meaning = definitions[language];
  function close() {
    selectionKey.current = "";
    setSelected(undefined);
    window.getSelection()?.removeAllRanges();
  }
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const change = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const selection = window.getSelection();
        if (!selection?.rangeCount || selection.isCollapsed) return;
        if (selecting.current) return;
        const root = anchor.current?.parentElement;
        if (!root) return;
        const passages = selectedPassages(root, selection.getRangeAt(0));
        if (!passages.length) return;
        const key = JSON.stringify(passages);
        if (key === selectionKey.current) return;
        selectionKey.current = key;
        nativeSelection.current = selection.toString();
        setSelected({
          text: passages.map((passage) => passage.text).join("\n"),
          passages,
        });
        haptic();
      }, 350);
    };
    const start = (event: PointerEvent) => {
      if (!popup.current?.contains(event.target as Node))
        selecting.current = true;
    };
    const finish = (event: Event) => {
      selecting.current = false;
      if (!popup.current?.contains(event.target as Node)) change();
    };
    const contextMenu = (event: MouseEvent) => {
      const target = event.target;
      const passage =
        target instanceof Element ? target.closest("[data-passage]") : null;
      if (passage && anchor.current?.parentElement?.contains(passage)) {
        event.preventDefault();
        finish(event);
      }
    };
    document.addEventListener("pointerdown", start);
    document.addEventListener("pointerup", finish);
    document.addEventListener("pointercancel", finish);
    document.addEventListener("touchend", finish);
    document.addEventListener("contextmenu", contextMenu);
    document.addEventListener("selectionchange", change);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("selectionchange", change);
      document.removeEventListener("pointerdown", start);
      document.removeEventListener("pointerup", finish);
      document.removeEventListener("pointercancel", finish);
      document.removeEventListener("touchend", finish);
      document.removeEventListener("contextmenu", contextMenu);
    };
  }, [location]);
  useEffect(() => {
    selectionKey.current = "";
    setSelected(undefined);
  }, [location]);
  useEffect(() => {
    void Promise.allSettled(definitionLanguages.map(loadDictionary));
  }, []);
  useEffect(() => {
    let active = true;
    setDefinitions({});
    setError("");
    setManualLanguage(undefined);
    if (!selected) return;
    if (selected.text.length > 150) {
      setLoading(false);
      return;
    }
    setLoading(true);
    void Promise.allSettled(
      definitionLanguages.map((option) => lookupWord(selected.text, option)),
    ).then((results) => {
      if (!active) return;
      const found: Partial<Record<DefinitionLanguage, string>> = {};
      const errors: string[] = [];
      results.forEach((result, index) => {
        if (result.status === "fulfilled" && result.value)
          found[definitionLanguages[index]] = result.value;
        else if (result.status === "rejected")
          errors.push(String(result.reason));
      });
      setDefinitions(found);
      setError(errors.join(" "));
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [selected]);
  useEffect(() => {
    if (!selected) return;
    const outside = (event: MouseEvent) => {
      if (!popup.current || popup.current.contains(event.target as Node))
        return;
      const current = window.getSelection()?.toString();
      // A completed drag starts a new selection rather than dismissing it.
      if (
        current &&
        current !== nativeSelection.current &&
        anchor.current?.parentElement?.contains(
          window.getSelection()?.anchorNode || null,
        )
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    document.addEventListener("click", outside, true);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("click", outside, true);
      document.removeEventListener("keydown", escape, true);
    };
  }, [selected]);
  return (
    <>
      <span ref={anchor} />
      {selected &&
        createPortal(
          <aside
            ref={popup}
            className="word-selection"
            aria-label="Selected text tools"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onTouchEnd={(e) => e.stopPropagation()}
          >
            <header className="word-selection-header">
              <div role="tablist" aria-label="Definition language">
                {definitionLanguages.map((option, index) => (
                  <button
                    key={option}
                    id={`${panelId}-${option}`}
                    aria-controls={panelId}
                    role="tab"
                    aria-selected={language === option}
                    disabled={loading || !definitions[option]}
                    title={
                      !loading && !definitions[option]
                        ? `No ${option} meaning available`
                        : undefined
                    }
                    tabIndex={language === option ? 0 : -1}
                    onClick={() => setManualLanguage(option)}
                    onKeyDown={(event) => {
                      if (
                        !["ArrowLeft", "ArrowRight", "Home", "End"].includes(
                          event.key,
                        )
                      )
                        return;
                      event.preventDefault();
                      const next =
                        event.key === "Home"
                          ? 0
                          : event.key === "End"
                            ? 1
                            : (index + 1) % 2;
                      if (!definitions[definitionLanguages[next]]) return;
                      setManualLanguage(definitionLanguages[next]);
                      event.currentTarget.parentElement
                        ?.querySelectorAll<HTMLButtonElement>("[role=tab]")
                        [next]?.focus();
                    }}
                  >
                    {option === "Malayalam" ? "മലയാളം" : option}
                  </button>
                ))}
              </div>
              <div className="actions">
                <button
                  aria-label="Highlight"
                  title="Highlight"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      const annotations = selected.passages.map((passage) => ({
                        target: passage.target,
                        text: JSON.stringify({
                          start: passage.start,
                          end: passage.end,
                          text: passage.text,
                        }),
                      }));
                      if (
                        annotations.some(
                          (annotation) => annotation.text.length > 20000,
                        )
                      )
                        throw new Error(
                          "Select a shorter passage to save a highlight.",
                        );
                      for (const annotation of annotations)
                        await onHighlight(annotation.target, annotation.text);
                      haptic();
                      close();
                    } catch (error) {
                      setError(String(error));
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  <Highlighter size={20} aria-hidden="true" />
                </button>
                <button aria-label="Close" title="Close" onClick={close}>
                  <X size={20} aria-hidden="true" />
                </button>
              </div>
            </header>
            <div
              className="word-selection-content"
              id={panelId}
              role="tabpanel"
              aria-labelledby={`${panelId}-${language}`}
            >
              <strong>{selected.text}</strong>
              <p
                role="status"
                lang={meaning && language === "Malayalam" ? "ml" : "en"}
              >
                {loading
                  ? "Looking up meanings…"
                  : meaning ||
                    "No dictionary meaning available for this selection. You can still highlight it."}
              </p>
              {error && <p role="alert">{error}</p>}
              {meaning && language === "Malayalam" && (
                <small className="muted">
                  Definitions from{" "}
                  <a
                    href="https://olam.in/p/open/enml"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Olam
                  </a>{" "}
                  ·{" "}
                  <a
                    href="/dictionaries/ODbL.txt"
                    target="_blank"
                    rel="noreferrer"
                  >
                    ODbL
                  </a>
                </small>
              )}
            </div>
          </aside>,
          document.body,
        )}
    </>
  );
}
