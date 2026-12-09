"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { type Theme } from "./theme-picker";
import { AppLink } from "./app-link";
import { Dropdown, SelectDropdown } from "./dropdown";
import { navigate as navigateUrl } from "@/lib/routes";
import { createPortal } from "react-dom";
import { ReaderCanvas } from "./reader-canvas";
import { ModelPicker } from "./model-picker";
import {
  BookOpen,
  Menu,
  Settings,
  Layers,
  Bookmark,
  Download,
  Check,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  FileText,
  CloudOff,
  Edit3,
  X,
} from "lucide-react";
import {
  api,
  local,
  fetchSource,
  fetchCards,
  cacheBook,
  cacheVersion,
  removeCache,
  saveMutation,
  sync,
  type CachedBook,
} from "@/lib/offline";
import {
  initialState,
  type SectionCards,
  type Source,
  type Mutation,
  type Annotation,
} from "@/lib/model";
import type { Run } from "@/lib/schema";
import { ImportPdfReader } from "./import-pdf-reader";
import { PdfPage } from "./pdf-page";
type Attempt = {
  id: string;
  status: string;
  input: number | null;
  output: number | null;
  cost: string | null;
  error: string | null;
};
type History = Run & { attempts: Attempt[] };
type Quote = {
  token: string;
  model: string;
  estimate: { input: number; output: number; cost: number };
  total: number;
};
export function BookView({
  book,
  online,
  onChange,
  onRefresh,
  onError,
  tab,
  onTabChange: setTab,
  sectionNumber,
  menuTarget,
  toolbarTarget,
  backHref,
  mobile,
  theme,
  onThemeChange,
  keepAwake,
  onKeepAwakeChange,
}: {
  book: CachedBook;
  keepAwake: boolean;
  onKeepAwakeChange: (value: boolean) => void;
  online: boolean;
  onChange: () => Promise<void>;
  onRefresh: () => Promise<void>;
  onError: (error: string) => void;
  tab: string;
  onTabChange: (tab: string) => void;
  sectionNumber?: number;
  menuTarget: HTMLElement | null;
  toolbarTarget: HTMLElement | null;
  backHref: string;
  mobile: boolean;
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
}) {
  const [cacheProgress, setCacheProgress] = useState<number | null>(null);
  const [cacheRetry, setCacheRetry] = useState(0);
  const controls = tab !== "read";
  const [textColor, setTextColor] = useState("");
  const [readingFont, setReadingFont] = useState("Georgia, serif");
  const [lineSpacing, setLineSpacing] = useState("1.6");
  const [paragraphSpacing, setParagraphSpacing] = useState("0.8");
  const [letterSpacing, setLetterSpacing] = useState("0");
  const readerFullscreen = useRef(tab === "read");
  const [wakeSupported, setWakeSupported] = useState(false);
  const [wakeStatus, setWakeStatus] = useState("");
  useEffect(() => {
    setWakeSupported("wakeLock" in navigator);
  }, []);
  useEffect(() => {
    if (!keepAwake || controls || tab !== "read" || !("wakeLock" in navigator))
      return;
    let stopped = false;
    let pending = false;
    let lock: WakeLockSentinel | undefined;
    async function acquire() {
      if (
        stopped ||
        pending ||
        document.visibilityState !== "visible" ||
        (lock && !lock.released)
      )
        return;
      pending = true;
      try {
        const acquired = await navigator.wakeLock.request("screen");
        if (stopped) {
          await acquired.release();
          return;
        }
        lock = acquired;
        setWakeStatus("");
        acquired.addEventListener("release", () => {
          if (!stopped) setWakeStatus("Screen awake paused by your device.");
        });
      } catch {
        if (!stopped)
          setWakeStatus(
            "Your browser or device could not keep the screen awake.",
          );
      } finally {
        pending = false;
      }
    }
    void acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", acquire);
      void lock?.release().catch(() => {});
    };
  }, [keepAwake, controls, tab, book.id]);

  useEffect(() => {
    readerFullscreen.current = tab === "read";
    let backgrounded = document.visibilityState === "hidden";
    const trackVisibility = () => {
      if (document.visibilityState === "hidden") backgrounded = true;
      else if (document.fullscreenElement) backgrounded = false;
    };
    const resumeFullscreen = () => {
      backgrounded = false;
      if (readerFullscreen.current && !document.fullscreenElement) {
        void document.documentElement
          .requestFullscreen({ navigationUI: "hide" })
          .catch(() => {});
      }
    };
    const restoreControls = () => {
      if (readerFullscreen.current && !document.fullscreenElement) {
        // App switching drops native fullscreen; keep the immersive reader.
        if (backgrounded || document.visibilityState === "hidden") return;
        readerFullscreen.current = false;
        navigateUrl(backHref);
      }
    };
    document.addEventListener("visibilitychange", trackVisibility);
    document.addEventListener("click", resumeFullscreen);
    document.addEventListener("fullscreenchange", restoreControls);
    return () => {
      document.removeEventListener("visibilitychange", trackVisibility);
      document.removeEventListener("click", resumeFullscreen);
      document.removeEventListener("fullscreenchange", restoreControls);
      if (readerFullscreen.current && document.fullscreenElement)
        void document.exitFullscreen().catch(() => {});
      readerFullscreen.current = false;
    };
  }, [book.id, tab, backHref]);

  function toggleControls() {
    readerFullscreen.current = false;
    if (document.fullscreenElement)
      void document.exitFullscreen().catch(() => {});
    navigateUrl(backHref);
  }
  const [fromEnd, setFromEnd] = useState(false);
  const [resetRevision, setResetRevision] = useState(0);
  const [source, setSource] = useState<Source | undefined>(book.source),
    [cards, setCards] = useState<SectionCards[]>(
      book.activeVersion ? book.versions?.[book.activeVersion] || [] : [],
    ),
    [page, setPage] = useState(0),
    [highlight, setHighlight] = useState<string>(),
    [blob, setBlob] = useState<Blob>(),
    [busy, setBusy] = useState(false),
    [history, setHistory] = useState<History[]>([]),
    [model, setModel] = useState("openai/gpt-4.1-mini"),
    [modelOptions, setModelOptions] = useState<{ id: string; name: string }[]>(
      [],
    ),
    [quote, setQuote] = useState<Quote>(),
    [aiAvailable, setAiAvailable] = useState(true),
    [edit, setEdit] = useState(false),
    [fontSize, setFontSize] = useState(19),
    [cacheStatus, setCacheStatus] = useState(
      book.cached ? "Saved offline" : "Preparing offline copy…",
    ),
    [note, setNote] = useState<{
      target: string;
      version: string;
      id?: string;
      text: string;
      revision: number;
    }>(),
    [noteText, setNoteText] = useState("");
  const noteDialog = useRef<HTMLDialogElement>(null);
  const [noteError, setNoteError] = useState("");
  useEffect(() => {
    const dialog = noteDialog.current;
    if (!note || !dialog) return;
    dialog.showModal();
    dialog.querySelector("textarea")?.focus();
    return () => dialog.close();
  }, [note]);
  const [title, setTitle] = useState(book.title),
    [author, setAuthor] = useState(book.author),
    [categories, setCategories] = useState(book.categories.join(", "));
  const version = book.activeVersion || "",
    state = book.state || initialState();
  useEffect(() => {
    if (
      source &&
      sectionNumber &&
      Number.isInteger(sectionNumber) &&
      sectionNumber > 0
    )
      setPage(Math.min(source.sections.length - 1, sectionNumber - 1));
  }, [sectionNumber, source]);
  function updateSection(index: number) {
    const url = new URL(window.location.href);
    url.searchParams.set("section", String(index + 1));
    navigateUrl(`${url.pathname}${url.search}`, true);
  }
  async function work(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  async function historyRefresh() {
    if (online) {
      setHistory(await api<History[]>(`books/${book.id}/runs`));
    }
  }
  useEffect(() => {
    setTitle(book.title);
    setAuthor(book.author);
    setCategories(book.categories.join(", "));
  }, [book.title, book.author, book.categories.join(",")]);
  useEffect(() => {
    setPage(
      Math.max(
        0,
        (Number.isInteger(sectionNumber) && sectionNumber! > 0
          ? sectionNumber! - 1
          : Number(book.state.progress.original?.location?.replace("p", "")) -
            1) || 0,
      ),
    );
    setSource(book.source);
    setQuote(undefined);
    setHighlight(undefined);
    setBlob(undefined);
    if (book.status !== "ready") return;
    let alive = true;
    (async () => {
      try {
        const db = await local();
        let saved = book;
        if (online) {
          const text = book.source || (await fetchSource(book.id));
          if (alive) setSource(text);
          if (book.format === "pdf") {
            if (
              "serviceWorker" in navigator &&
              process.env.NODE_ENV === "production"
            ) {
              await new Promise<void>((resolve, reject) => {
                const worker = navigator.serviceWorker;
                const ready = () => {
                  if (!worker.controller) return;
                  clearTimeout(timer);
                  worker.removeEventListener("controllerchange", ready);
                  resolve();
                };
                const timer = setTimeout(() => {
                  worker.removeEventListener("controllerchange", ready);
                  reject(
                    new Error(
                      "Offline reader is not ready. Retry saving this book.",
                    ),
                  );
                }, 15000);
                worker.addEventListener("controllerchange", ready);
                void worker.ready.then(ready);
              });
            }
            await import("pdfjs-dist");
          }
          saved = await cacheBook(
            { ...book, source: text },
            (completed, label) => {
              if (alive) {
                setCacheProgress(completed);
                setCacheStatus(label);
              }
            },
          );
          void navigator.storage?.persist?.().catch(() => {});
        }
        if (!saved.source)
          throw new Error(
            "This book has not been saved offline. Open it while connected first.",
          );
        if (alive) {
          setSource(saved.source);
          setBlob(await db.get("assets", `${book.id}:original`));
          setCacheStatus(
            saved.cached ? "Saved offline" : "Offline copy incomplete",
          );
          await onChange();
        }
      } catch (e) {
        if (alive) {
          setCacheProgress(null);
          setCacheStatus("Offline copy incomplete");
          onError(String(e));
        }
      }
    })();
    if (online) {
      void historyRefresh().catch((e) => onError(String(e)));
      void api<{ model: string; aiEnabled?: boolean }>("settings")
        .then((s) => {
          setModel(s.model);
          setAiAvailable(s.aiEnabled !== false);
        })
        .catch(() => {});
      void api<{ id: string; name: string }[]>("models")
        .then(setModelOptions)
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, [
    book.id,
    book.status,
    book.sourceVersion,
    book.activeVersion,
    online,
    cacheRetry,
  ]);
  useEffect(() => {
    if (!version) {
      setCards([]);
      return;
    }
    let alive = true;
    (async () => {
      try {
        const cached = await (await local()).get("books", book.id);
        let data = cached?.versions?.[version];
        if (!data && online) {
          data = await fetchCards(book.id, version);
          await cacheVersion(book.id, version, data);
        }
        if (alive) setCards(data || []);
      } catch (e) {
        onError(String(e));
      }
    })();
    return () => {
      alive = false;
    };
  }, [book.id, version, online]);
  useEffect(() => {
    if (!online || tab !== "processing") return;
    const timer = setInterval(() => {
      if (!document.hidden) void historyRefresh().catch(() => {});
    }, 30000);
    return () => clearInterval(timer);
  }, [book.id, online, tab]);
  useEffect(() => {
    if (tab === "cards" && state.progress[version]?.location) {
      const id = state.progress[version].location;
      document
        .getElementById(`card-${id}`)
        ?.scrollIntoView({ block: "center" });
    }
  }, [tab, version, cards]);
  async function mutate(mutation: Mutation) {
    await saveMutation(book.id, mutation);
    await onChange();
    if (online) {
      await sync();
      await onChange();
    }
  }
  async function progress(
    key: string,
    location: string,
    furthest: number,
    completed: string[] = [],
    finished = false,
    reset = false,
  ) {
    const now = new Date().toISOString();
    await mutate({
      id: crypto.randomUUID(),
      kind: "progress",
      version: key,
      epoch: reset
        ? new Date(
            Math.max(
              Date.now(),
              Date.parse(
                state.progress[key]?.epoch || "1970-01-01T00:00:00.000Z",
              ) + 1,
            ),
          ).toISOString()
        : state.progress[key]?.epoch || "1970-01-01T00:00:00.000Z",
      reset,
      location,
      furthest,
      completed,
      at: now,
      finished,
    });
  }
  async function navigate(index: number, target?: string, fromEnd = false) {
    if (!source) return;
    const next = Math.max(0, Math.min(source.sections.length - 1, index));
    setFromEnd(fromEnd);
    setPage(next);
    updateSection(next);
    setHighlight(target);
    await progress(
      "original",
      source.sections[next].id,
      (next + 1) / source.sections.length,
    );
  }
  async function jump(id: string) {
    const index =
      source?.sections.findIndex((s) =>
        s.paragraphs.some((p) => p.id === id),
      ) ?? -1;
    if (index >= 0) {
      setTab("read");
      await navigate(index, id);
    }
  }
  function openNote(target: string, key: string, old?: Annotation) {
    setNote({
      target,
      version: key,
      id: old?.id,
      text: old?.text || "",
      revision: old?.revision || 0,
    });
    setNoteText(old?.text || "");
    setNoteError("");
  }
  async function bookmark(target: string, key: string) {
    const old = state.annotations.find(
      (a) =>
        a.kind === "bookmark" &&
        a.target === target &&
        a.version === key &&
        !a.deleted,
    );
    await mutate({
      id: crypto.randomUUID(),
      kind: "bookmark",
      annotationId: old?.id || crypto.randomUUID(),
      version: key,
      target,
      text: "",
      baseRevision: old?.revision || 0,
      deleted: !!old,
    });
  }
  async function download(converted = false) {
    let file = blob;
    if (converted || !file) {
      if (!online) throw new Error("Original file is not cached");
      const { url } = await api<{ url: string }>(
        `books/${book.id}/file${converted ? "?kind=converted" : ""}`,
      );
      const r = await fetch(url);
      if (!r.ok) throw new Error("Download failed");
      file = await r.blob();
    }
    const url = URL.createObjectURL(file),
      a = document.createElement("a");
    a.href = url;
    a.download = `${book.title}.${converted ? "epub" : book.format}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  const chapters = useMemo(() => {
    const seen = new Set<string>();
    return (source?.sections || []).flatMap((entry, index) => {
      const title = entry.chapter.trim().toLocaleLowerCase();
      if (title && seen.has(title)) return [];
      if (title) seen.add(title);
      return [{ entry, index }];
    });
  }, [source]);
  const section = source?.sections[page];
  const cardList = cards.flatMap((s) => s.cards);
  const complete = state.progress[version]?.completed || [];
  const annotations = state.annotations.filter(
    (annotation) => !annotation.deleted,
  );
  const noteChapter =
    note?.version === "original"
      ? source?.sections.find((entry) =>
          entry.paragraphs.some((paragraph) => paragraph.id === note.target),
        )
      : undefined;
  const noteCard =
    note?.version === version
      ? cardList.find((entry) => entry.id === note.target)
      : undefined;
  const noteContext =
    noteChapter?.chapter ||
    noteCard?.title ||
    (note?.target === "book"
      ? book.title
      : note?.version === "original"
        ? "Book passage"
        : "Idea card");
  const noteExcerpt =
    noteChapter?.paragraphs.find((paragraph) => paragraph.id === note?.target)
      ?.text || noteCard?.idea;
  const toolbar = (
    <div className="reader-toolbar">
      {!mobile && (
        <AppLink className="reader-back" href={backHref}>
          <ChevronLeft size={17} />
          Back to library
        </AppLink>
      )}
      <SelectDropdown
        className="book-view-picker"
        label="Book view"
        value={tab}
        onChange={setTab}
        options={[
          { value: "read", label: "Read book" },
          { value: "cards", label: "Idea cards" },
          { value: "notes", label: "Notes & bookmarks" },
          { value: "processing", label: "AI processing" },
        ]}
      />
      <div
        className={`offline-save${cacheStatus === "Saved offline" ? " offline-saved" : ""}`}
        role="status"
        title={cacheStatus}
      >
        <CloudOff size={12} />
        <span
          className={cacheStatus === "Saved offline" ? "sr-only" : undefined}
        >
          {cacheStatus}
        </span>
        {cacheProgress !== null && cacheProgress < 3 && (
          <progress
            aria-label="Offline download progress"
            max={3}
            value={cacheProgress}
          />
        )}
        {online && cacheStatus === "Offline copy incomplete" && (
          <button onClick={() => setCacheRetry((value) => value + 1)}>
            Retry
          </button>
        )}
      </div>
    </div>
  );
  return (
    <section
      className={`book-detail ${tab === "read" && book.status === "ready" ? "reader-mode" : ""} ${!controls && tab === "read" ? "reader-immersive" : ""}`}
    >
      {!mobile && book.status !== "ready" && (
        <AppLink className="reader-back" href={backHref}>
          <ChevronLeft size={17} />
          Back to library
        </AppLink>
      )}
      {menuTarget &&
        createPortal(
          <div
            onClick={() => {
              const menu = menuTarget.closest("details");
              if (menu) {
                menu.open = false;
                menu.querySelector("summary")?.focus();
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                const menu = menuTarget.closest("details");
                if (menu) {
                  menu.open = false;
                  menu.querySelector("summary")?.focus();
                }
              }
            }}
          >
            <button onClick={() => setEdit(true)} disabled={!online}>
              <Edit3 size={16} />
              Edit details
            </button>
            <button onClick={() => work(() => download())}>
              <Download size={16} />
              Download original
            </button>
            <button
              disabled={!source || busy}
              onClick={() =>
                work(() =>
                  progress("original", section?.id || "p1", 1, [], true),
                )
              }
            >
              <Check size={16} />
              Mark finished
            </button>
            <button
              disabled={!source || busy}
              onClick={() =>
                work(async () => {
                  await progress("original", "p1", 0, [], false, true);
                  for (const key of Object.keys(localStorage)) {
                    if (key.startsWith(`reader-page:${book.id}:`))
                      localStorage.removeItem(key);
                  }
                  setFromEnd(false);
                  setPage(0);
                  updateSection(0);
                  setResetRevision((revision) => revision + 1);
                })
              }
            >
              <RefreshCw size={16} />
              Reset progress
            </button>
          </div>,
          menuTarget,
        )}
      {book.status !== "ready" ? (
        <div className="processing-state">
          <FileText size={30} />
          <h2>
            {book.status === "cancelled"
              ? "Import cancelled"
              : book.status === "failed"
                ? "Import needs attention"
                : "Preparing your book"}
          </h2>
          <p>
            {book.status === "uploading"
              ? "Upload is incomplete. Add the same file again to resume."
              : book.error ||
                `Stage: ${book.status}. ${book.extractedPages || 0} / ${book.pageCount || "…"} sections extracted. Original file stays in your private storage.`}
          </p>
          {["queued", "extracting", "converting"].includes(book.status) && (
            <button
              disabled={!online || busy}
              onClick={() =>
                work(async () => {
                  await api(`books/${book.id}/cancel-import`, {
                    method: "POST",
                  });
                  await onRefresh();
                })
              }
            >
              Cancel remaining extraction
            </button>
          )}
          {["failed", "cancelled"].includes(book.status) && (
            <button
              disabled={!online || busy}
              className="primary"
              onClick={() =>
                work(async () => {
                  await api(`books/${book.id}/retry-import`, {
                    method: "POST",
                  });
                  await onRefresh();
                })
              }
            >
              Retry import
            </button>
          )}
          {tab === "read" &&
            book.format === "pdf" &&
            book.pageCount > 0 &&
            [
              "queued",
              "extracting",
              "converting",
              "failed",
              "cancelled",
            ].includes(book.status) && (
              <ImportPdfReader
                key={book.id}
                id={book.id}
                pageCount={book.pageCount}
                initialPage={
                  Number(state.progress.original?.location?.replace("p", "")) ||
                  1
                }
                online={online}
                theme={theme}
                onPage={(page) =>
                  work(() =>
                    progress("original", `p${page}`, page / book.pageCount),
                  )
                }
              />
            )}
        </div>
      ) : (
        <>
          {mobile && toolbarTarget
            ? createPortal(toolbar, toolbarTarget)
            : toolbar}
          {tab === "read" && (
            <div className="reading-layout">
              <div className="reader-column">
                {!section ? (
                  <p>Loading reader…</p>
                ) : (
                  <ReaderCanvas
                    key={`${book.id}:${section.id}:${resetRevision}`}
                    location={`${book.id}:${section.id}`}
                    fromEnd={fromEnd}
                    target={highlight}
                    busy={busy}
                    bookPage={section.page || page + 1}
                    bookPages={Math.max(
                      book.pageCount || 0,
                      source?.sections.at(-1)?.page || 0,
                      source?.sections.length || 1,
                    )}
                    previous={page > 0}
                    next={!!source && page < source.sections.length - 1}
                    onSection={(direction) => {
                      void navigate(
                        page + direction,
                        undefined,
                        direction < 0,
                      ).catch((error) => onError(String(error)));
                    }}
                    controls={controls}
                    onToggle={toggleControls}
                    sections={
                      <Dropdown
                        className="icon-select reader-sections"
                        label="Contents"
                        onOpen={(menu) => {
                          const panel = menu.querySelector(
                            ".reader-section-options",
                          );
                          const current = menu.querySelector<HTMLElement>(
                            '[aria-current="location"]',
                          );
                          if (panel && current)
                            panel.scrollTop = Math.max(
                              0,
                              current.offsetTop - panel.clientHeight / 2,
                            );
                        }}
                        summary={<Menu size={20} />}
                      >
                        <div className="dropdown-panel reader-section-options">
                          <div className="reader-section-navigation">
                            <button
                              aria-label="Previous section"
                              disabled={page <= 0 || busy}
                              onClick={() => work(() => navigate(page - 1))}
                            >
                              <ChevronLeft size={18} />
                            </button>
                            <span className="reader-section-status">
                              Section {page + 1} of{" "}
                              {source?.sections.length || 1}
                            </span>
                            <button
                              aria-label="Next section"
                              disabled={
                                !source ||
                                page >= source.sections.length - 1 ||
                                busy
                              }
                              onClick={() => work(() => navigate(page + 1))}
                            >
                              <ChevronRight size={18} />
                            </button>
                          </div>
                          <div className="chapter-list">
                            {chapters.map(({ entry: s, index }) => (
                              <button
                                key={s.id}
                                aria-current={
                                  section?.chapter
                                    .trim()
                                    .toLocaleLowerCase() ===
                                  s.chapter.trim().toLocaleLowerCase()
                                    ? "location"
                                    : undefined
                                }
                                disabled={busy}
                                onClick={(e) => {
                                  const menu =
                                    e.currentTarget.closest("details");
                                  if (menu) menu.open = false;
                                  void work(() =>
                                    navigate(source.sections.indexOf(s)),
                                  );
                                }}
                              >
                                <span className="reader-section-title">
                                  {s.chapter || `Section ${index + 1}`}
                                </span>
                                <span className="reader-section-number">
                                  {s.page || index + 1}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      </Dropdown>
                    }
                    settings={
                      <>
                        <Dropdown
                          label="Reader settings"
                          className="icon-select reader-typography"
                          summary={<Settings size={20} />}
                        >
                          <div className="dropdown-panel typography-options">
                            <label className="wake-setting">
                              <input
                                type="checkbox"
                                checked={keepAwake}
                                disabled={!wakeSupported}
                                onChange={(event) =>
                                  onKeepAwakeChange(event.target.checked)
                                }
                              />
                              Keep screen awake in fullscreen
                            </label>
                            {!wakeSupported && (
                              <small className="muted">
                                Unavailable in this browser.
                              </small>
                            )}
                            {keepAwake && wakeStatus && (
                              <small role="status">{wakeStatus}</small>
                            )}
                            <h3 className="reader-settings-heading">
                              Reader settings
                            </h3>
                            <div>
                              <span>Text color</span>
                              <SelectDropdown
                                keepOpen
                                label="Text color"
                                value={textColor}
                                onChange={setTextColor}
                                disabled={book.format === "pdf"}
                                options={[
                                  { value: "", label: "Match background" },
                                  { value: "#202d29", label: "Charcoal" },
                                  { value: "#e4e9e6", label: "Soft white" },
                                  { value: "#705334", label: "Sepia" },
                                ]}
                              />
                            </div>
                            <div>
                              <span>Background color</span>
                              <SelectDropdown
                                keepOpen
                                label="Background color"
                                value={theme}
                                onChange={(value) =>
                                  onThemeChange(value as Theme)
                                }
                                options={[
                                  { value: "white", label: "White" },
                                  { value: "paper", label: "Paper" },
                                  { value: "dark", label: "Dark" },
                                  { value: "amoled", label: "AMOLED" },
                                ]}
                              />
                            </div>
                            <div>
                              <span>Text size</span>
                              <SelectDropdown
                                keepOpen
                                label="Text size"
                                value={String(fontSize)}
                                onChange={(value) => setFontSize(Number(value))}
                                disabled={book.format === "pdf"}
                                options={[
                                  { value: "17", label: "Small" },
                                  { value: "19", label: "Medium" },
                                  { value: "23", label: "Large" },
                                  { value: "28", label: "Extra large" },
                                ]}
                              />
                            </div>

                            <div>
                              <span>Reading font</span>
                              <SelectDropdown
                                disabled={book.format === "pdf"}
                                keepOpen
                                label="Reading font"
                                value={readingFont}
                                onChange={setReadingFont}
                                options={[
                                  {
                                    value: "Literata, Georgia, serif",
                                    label: "Literata",
                                  },
                                  {
                                    value:
                                      "'Libre Baskerville', Georgia, serif",
                                    label: "Libre Baskerville",
                                  },
                                  {
                                    value: "OpenDyslexic, sans-serif",
                                    label: "OpenDyslexic",
                                  },
                                  {
                                    value: "'Alice', serif",
                                    label: "Alice",
                                  },
                                  {
                                    value: "'Comfortaa', sans-serif",
                                    label: "Comfortaa",
                                  },
                                  {
                                    value: "'Merriweather', serif",
                                    label: "Merriweather",
                                  },
                                  {
                                    value: "'Noto Serif', serif",
                                    label: "Noto Serif",
                                  },
                                  {
                                    value: "'Roboto', sans-serif",
                                    label: "Roboto",
                                  },
                                  { value: "Georgia, serif", label: "Georgia" },
                                  {
                                    value:
                                      "Palatino, 'Palatino Linotype', 'Book Antiqua', serif",
                                    label: "Palatino",
                                  },
                                  {
                                    value: "ui-serif, serif",
                                    label: "System serif",
                                  },
                                  {
                                    value:
                                      "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
                                    label: "System sans",
                                  },
                                ]}
                              />
                            </div>
                            <div>
                              <span>Line spacing</span>
                              <SelectDropdown
                                disabled={book.format === "pdf"}
                                keepOpen
                                label="Line spacing"
                                value={lineSpacing}
                                onChange={setLineSpacing}
                                options={[
                                  { value: "1.4", label: "Compact" },
                                  { value: "1.6", label: "Comfortable" },
                                  { value: "1.8", label: "Relaxed" },
                                ]}
                              />
                            </div>
                            <div>
                              <span>Paragraph spacing</span>
                              <SelectDropdown
                                disabled={book.format === "pdf"}
                                keepOpen
                                label="Paragraph spacing"
                                value={paragraphSpacing}
                                onChange={setParagraphSpacing}
                                options={[
                                  { value: "0.4", label: "Small" },
                                  { value: "0.8", label: "Medium" },
                                  { value: "1.2", label: "Large" },
                                ]}
                              />
                            </div>
                            <div>
                              <span>Letter spacing</span>
                              <SelectDropdown
                                disabled={book.format === "pdf"}
                                keepOpen
                                label="Letter spacing"
                                value={letterSpacing}
                                onChange={setLetterSpacing}
                                options={[
                                  { value: "0", label: "Normal" },
                                  { value: "0.025", label: "Wide" },
                                  { value: "0.05", label: "Wider" },
                                ]}
                              />
                            </div>
                          </div>
                        </Dropdown>
                      </>
                    }
                  >
                    <div className="reader-pages">
                      {section.warnings.length > 0 && (
                        <details className="coverage-warning">
                          <summary>
                            Source inspection · {section.warnings.length}{" "}
                            notices
                          </summary>
                          {section.warnings.map((w, i) => (
                            <p key={i}>{w}</p>
                          ))}
                        </details>
                      )}
                      {book.format === "pdf" && blob && (
                        <PdfPage
                          theme={theme}
                          blob={blob}
                          section={section}
                          highlight={highlight}
                        />
                      )}
                      <article
                        className="reflow"
                        style={{
                          fontSize,
                          color: textColor || undefined,
                          fontFamily: readingFont,
                          lineHeight: lineSpacing,
                          letterSpacing: `${letterSpacing}em`,
                        }}
                      >
                        {section.paragraphs[0]?.text?.trim() !==
                          section.chapter.trim() && <h2>{section.chapter}</h2>}
                        {book.format === "pdf" && (
                          <p className="muted">
                            Selectable text and passage tools · original page
                            shown above
                          </p>
                        )}
                        {section.paragraphs.map((p) => (
                          <div
                            key={p.id}
                            id={`source-${p.id}`}
                            className={`passage ${highlight === p.id ? "highlight" : ""}`}
                            style={{ marginBottom: `${paragraphSpacing}em` }}
                          >
                            {p.text && <p>{p.text}</p>}
                            {p.image && (
                              <figure>
                                <img
                                  src={p.image}
                                  alt={`Original illustration in ${section.chapter}`}
                                />
                                <figcaption>
                                  Inspect this illustration; it is not analyzed
                                  by AI.
                                </figcaption>
                              </figure>
                            )}
                            <div className="passage-tools">
                              <button
                                aria-label="Bookmark"
                                title="Bookmark passage"
                                onClick={() =>
                                  work(() => bookmark(p.id, "original"))
                                }
                              >
                                <Bookmark
                                  size={14}
                                  fill={
                                    state.annotations.some(
                                      (a) =>
                                        a.target === p.id &&
                                        a.kind === "bookmark" &&
                                        !a.deleted,
                                    )
                                      ? "currentColor"
                                      : "none"
                                  }
                                />
                                Bookmark
                              </button>
                              <button
                                aria-label="Add note"
                                title="Add note"
                                onClick={() => openNote(p.id, "original")}
                              >
                                <Edit3 size={14} />
                                Add note
                              </button>
                            </div>
                          </div>
                        ))}
                      </article>
                    </div>
                  </ReaderCanvas>
                )}
              </div>
            </div>
          )}
          {tab === "cards" && (
            <div className="cards-layout">
              <div className="section-heading">
                <div>
                  <h2>Ideas worth keeping</h2>
                  <p className="muted">
                    {complete.length} / {cardList.length} cards read · opening a
                    source does not complete a card.
                  </p>
                </div>
                <button
                  disabled={!version || busy}
                  onClick={() =>
                    work(() => progress(version, "", 0, [], false, true))
                  }
                >
                  Reset card progress
                </button>
              </div>
              <p className="coverage-warning">
                Cards explain extracted text and may miss nuance. Visuals and
                extraction gaps require source inspection.
              </p>
              {!version ? (
                <div className="empty-state">
                  <Layers size={35} />
                  <h3>Your cards start here</h3>
                  <p>
                    Generate cards in AI processing, then select the completed
                    version.
                  </p>
                  <button
                    className="primary"
                    onClick={() => setTab("processing")}
                  >
                    Open AI processing
                  </button>
                </div>
              ) : (
                cards.map((group, i) => (
                  <section key={i} className="chapter-cards">
                    <h3>
                      {
                        source?.sections.find((s) => s.id === group.sectionId)
                          ?.chapter
                      }{" "}
                      · {group.sectionId}
                    </h3>
                    {group.gaps.map((gap, j) => (
                      <p className="coverage-warning" key={j}>
                        {gap}
                      </p>
                    ))}
                    {group.cards.map((card) => (
                      <article
                        key={card.id}
                        id={`card-${card.id}`}
                        className={`idea-card ${complete.includes(card.id) ? "completed" : ""}`}
                      >
                        <div className="card-title">
                          <h2>{card.title}</h2>
                          <button
                            aria-label="Bookmark card"
                            onClick={() =>
                              work(() => bookmark(card.id, version))
                            }
                          >
                            <Bookmark
                              size={18}
                              fill={
                                state.annotations.some(
                                  (a) =>
                                    a.target === card.id &&
                                    a.kind === "bookmark" &&
                                    !a.deleted,
                                )
                                  ? "currentColor"
                                  : "none"
                              }
                            />
                          </button>
                        </div>
                        <p>{card.idea}</p>
                        <details>
                          <summary>Explore the reasoning</summary>
                          {[
                            ["Arguments", card.arguments],
                            ["Examples", card.examples],
                            ["Caveats", card.caveats],
                          ].map(([label, items]) => (
                            <div key={label as string}>
                              <h4>{label}</h4>
                              {(items as string[]).length ? (
                                <ul>
                                  {(items as string[]).map((text, j) => (
                                    <li key={j}>{text}</li>
                                  ))}
                                </ul>
                              ) : (
                                <p className="muted">
                                  No {String(label).toLowerCase()} in this card.
                                </p>
                              )}
                            </div>
                          ))}
                        </details>
                        <div className="source-links">
                          {card.sources.map((id) => (
                            <button
                              key={id}
                              onClick={() =>
                                work(async () => {
                                  await progress(
                                    version,
                                    card.id,
                                    state.progress[version]?.furthest || 0,
                                  );
                                  await jump(id);
                                })
                              }
                            >
                              <BookOpen size={14} />
                              Read source · {id}
                            </button>
                          ))}
                        </div>
                        <footer>
                          <button onClick={() => openNote(card.id, version)}>
                            <Edit3 size={15} />
                            Add note
                          </button>
                          <button
                            className={
                              complete.includes(card.id)
                                ? "read-button"
                                : "primary"
                            }
                            disabled={complete.includes(card.id)}
                            onClick={() =>
                              work(() =>
                                progress(
                                  version,
                                  card.id,
                                  (complete.length + 1) /
                                    Math.max(1, cardList.length),
                                  [card.id],
                                ),
                              )
                            }
                          >
                            <Check size={16} />
                            {complete.includes(card.id)
                              ? "Read"
                              : "Mark as read"}
                          </button>
                        </footer>
                      </article>
                    ))}
                  </section>
                ))
              )}
            </div>
          )}
          {tab === "notes" && (
            <div className="notes-list">
              <header className="notes-heading">
                <h2>Notes & bookmarks</h2>
                <p className="muted">
                  {annotations.length} saved{" "}
                  {annotations.length === 1 ? "item" : "items"}
                </p>
              </header>
              {annotations.length === 0 && (
                <div className="notes-empty">
                  <Bookmark size={24} />
                  <h3>Keep something worth returning to</h3>
                  <p>
                    Save a passage, idea card or note while reading. You’ll find
                    it here.
                  </p>
                </div>
              )}
              {annotations.map((a) => {
                const chapter =
                  a.version === "original"
                    ? source?.sections.find((entry) =>
                        entry.paragraphs.some(
                          (paragraph) => paragraph.id === a.target,
                        ),
                      )
                    : undefined;
                const passage = chapter?.paragraphs.find(
                  (paragraph) => paragraph.id === a.target,
                );
                const card =
                  a.version === version
                    ? cardList.find((entry) => entry.id === a.target)
                    : undefined;
                const context =
                  a.target === "book"
                    ? book.title
                    : chapter?.chapter ||
                      card?.title ||
                      (a.version === "original" ? "Book passage" : "Idea card");
                const excerpt = passage?.text || card?.idea;
                return (
                  <article className="note-card" key={a.id}>
                    <div className="note-heading">
                      <span className="note-kind">
                        {a.kind === "bookmark" ? (
                          <Bookmark size={16} />
                        ) : (
                          <FileText size={16} />
                        )}
                        {a.kind === "bookmark" ? "Bookmark" : "Note"}
                      </span>
                      <button
                        className="icon-button"
                        aria-label="Delete annotation"
                        title="Delete annotation"
                        disabled={busy}
                        onClick={() =>
                          work(() =>
                            mutate({
                              id: crypto.randomUUID(),
                              kind: a.kind,
                              annotationId: a.id,
                              version: a.version,
                              target: a.target,
                              text: a.text,
                              baseRevision: a.revision,
                              deleted: true,
                            }),
                          )
                        }
                      >
                        <X size={16} />
                      </button>
                    </div>
                    {a.conflictOf && (
                      <p className="coverage-warning">
                        Conflicting edit preserved as a separate copy.
                      </p>
                    )}
                    <h3 className="note-context">{context}</h3>
                    {a.kind === "note" ? (
                      <p className="note-text">{a.text}</p>
                    ) : (
                      <p className="note-text">
                        {a.target === "book"
                          ? "Bookmarked for later reading."
                          : excerpt || a.text || "Saved item"}
                      </p>
                    )}
                    {a.kind === "note" && excerpt && (
                      <blockquote className="note-excerpt">
                        {excerpt}
                      </blockquote>
                    )}
                    <div className="actions">
                      {a.version === "original" ? (
                        <button
                          onClick={() =>
                            a.target === "book"
                              ? setTab("read")
                              : work(() => jump(a.target))
                          }
                        >
                          <BookOpen size={15} />
                          {a.target === "book" ? "Open book" : "Open passage"}
                        </button>
                      ) : (
                        <small>
                          {card
                            ? "Saved from an idea card."
                            : "Select the saved card’s version in AI processing to view its source."}
                        </small>
                      )}
                      {a.kind === "note" && (
                        <button
                          onClick={() => openNote(a.target, a.version, a)}
                        >
                          <Edit3 size={15} />
                          Edit note
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          {tab === "processing" && (
            <div className="processing-panel">
              <div className="generation-box">
                <Layers size={26} />
                <h2>Read deeper, one idea at a time.</h2>
                <p>
                  Chapter-led cards cover ideas, arguments, examples, and
                  caveats. Every card links back to your book.
                </p>
                <ModelPicker
                  model={model}
                  models={modelOptions}
                  onChange={(value) => {
                    setModel(value);
                    setQuote(undefined);
                  }}
                />
                <button
                  className="primary"
                  disabled={!online || busy || !model.trim() || !aiAvailable}
                  onClick={() =>
                    work(async () => {
                      setQuote(
                        await api<Quote>(`books/${book.id}/estimate`, {
                          method: "POST",
                          body: JSON.stringify({ model }),
                        }),
                      );
                    })
                  }
                >
                  Estimate generation
                </button>
                {quote && (
                  <div className="estimate">
                    <h3>Before you start</h3>
                    <dl>
                      <div>
                        <dt>Input tokens</dt>
                        <dd>≈ {quote.estimate.input.toLocaleString()}</dd>
                      </div>
                      <div>
                        <dt>Output tokens</dt>
                        <dd>≈ {quote.estimate.output.toLocaleString()}</dd>
                      </div>
                      <div>
                        <dt>Estimated cost</dt>
                        <dd>US${quote.estimate.cost.toFixed(4)}</dd>
                      </div>
                      <div>
                        <dt>Processing sections</dt>
                        <dd>{quote.total}</dd>
                      </div>
                    </dl>
                    <p className="muted">
                      Approximate token and cost estimates. Actual output and
                      retries can increase cost. Vercel, database, and storage
                      charges are separate. Estimate expires in 15 minutes.
                    </p>
                    <button
                      className="primary"
                      disabled={busy || !online}
                      onClick={() =>
                        work(async () => {
                          await api(`books/${book.id}/runs`, {
                            method: "POST",
                            body: JSON.stringify({
                              id: crypto.randomUUID(),
                              token: quote.token,
                            }),
                          });
                          setQuote(undefined);
                          await onRefresh();
                          await historyRefresh();
                        })
                      }
                    >
                      Confirm and generate cards
                    </button>
                  </div>
                )}
              </div>
              <p className="muted">
                Processing runs through this app’s requests. Keep the app open
                to continue; saved work resumes when reopened.
              </p>
              {!aiAvailable && (
                <p className="coverage-warning">
                  AI processing is disabled in APP_CONFIG.
                </p>
              )}
              <h2>Generation history</h2>
              {history.length === 0 && (
                <p className="muted">
                  No generations yet. Importing a book never starts AI
                  automatically.
                </p>
              )}
              {history.map((run) => {
                const costs = run.attempts.filter((a) => a.cost !== null),
                  unknown = run.attempts.length - costs.length;
                return (
                  <article className="run-card" key={run.id}>
                    <div className="section-heading">
                      <div>
                        <h3>{run.model}</h3>
                        <small>
                          {new Date(run.createdAt).toLocaleString()} · version{" "}
                          {run.id.slice(0, 8)}
                        </small>
                      </div>
                      <span className="badge">{run.status}</span>
                    </div>
                    <p>
                      {run.completed} / {run.total} processing sections
                      completed
                    </p>
                    <div className="progress-track">
                      <span
                        style={{
                          width: `${(run.completed / run.total) * 100}%`,
                        }}
                      />
                    </div>
                    <p className="muted">
                      Actual input:{" "}
                      {run.attempts
                        .reduce((n, a) => n + (a.input || 0), 0)
                        .toLocaleString()}{" "}
                      tokens · output:{" "}
                      {run.attempts
                        .reduce((n, a) => n + (a.output || 0), 0)
                        .toLocaleString()}{" "}
                      tokens
                      {run.attempts.some(
                        (a) => a.input === null || a.output === null,
                      )
                        ? " (some usage unavailable)"
                        : ""}
                      <br />
                      Recorded cost: US$
                      {costs.reduce((n, a) => n + Number(a.cost), 0).toFixed(4)}
                      {unknown
                        ? ` · ${unknown} attempt(s) with unavailable cost`
                        : ""}{" "}
                      · {run.attempts.length} attempts
                      <br />
                      Estimate: {run.estimate.input.toLocaleString()} input /{" "}
                      {run.estimate.output.toLocaleString()} output tokens · US$
                      {run.estimate.cost.toFixed(4)}
                    </p>
                    {run.error && <p className="error">{run.error}</p>}
                    <div className="actions">
                      {["queued", "running"].includes(run.status) && (
                        <button
                          disabled={!online || busy}
                          onClick={() =>
                            work(async () => {
                              await api(
                                `books/${book.id}/runs/${run.id}/cancel`,
                                { method: "POST" },
                              );
                              await historyRefresh();
                            })
                          }
                        >
                          Cancel remaining work
                        </button>
                      )}
                      {run.status === "failed" && (
                        <button
                          disabled={!online || busy}
                          onClick={() =>
                            work(async () => {
                              await api(
                                `books/${book.id}/runs/${run.id}/retry`,
                                { method: "POST" },
                              );
                              await onRefresh();
                              await historyRefresh();
                            })
                          }
                        >
                          Retry unfinished sections
                        </button>
                      )}
                      {run.status === "done" && (
                        <button
                          className="primary"
                          disabled={!online || busy || version === run.id}
                          onClick={() =>
                            work(async () => {
                              await api(
                                `books/${book.id}/runs/${run.id}/activate`,
                                { method: "POST" },
                              );
                              await onRefresh();
                              setTab("cards");
                            })
                          }
                        >
                          {version === run.id
                            ? "Selected version"
                            : "Use this card version"}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
              <h2>Source coverage</h2>
              <p className="muted">
                A processing checklist, not a guarantee that every nuance is
                preserved.
              </p>
              {source?.warnings.map((w, i) => (
                <p key={i} className="coverage-warning">
                  {w}
                </p>
              ))}
              {source?.sections.map((s) => (
                <details className="coverage-row" key={s.id}>
                  <summary>
                    {s.chapter} · {s.id} ·{" "}
                    {s.paragraphs.some((p) => p.text)
                      ? "Text extracted"
                      : "No usable text"}
                    {cards.some(
                      (c) =>
                        c.sectionId === s.id ||
                        c.coveredSections?.includes(s.id),
                    )
                      ? " · Cards available"
                      : ""}
                    {s.warnings.length ? " · Inspect source" : ""}
                  </summary>
                  {s.warnings.map((w, i) => (
                    <p key={i}>{w}</p>
                  ))}
                  <button
                    onClick={() =>
                      work(async () => {
                        setTab("read");
                        await navigate(source.sections.indexOf(s));
                      })
                    }
                  >
                    Inspect this section
                  </button>
                </details>
              ))}
              <div className="actions">
                <button
                  onClick={() =>
                    work(async () => {
                      await removeCache(book.id);
                      setCacheStatus("Local copy removed");
                      await onChange();
                    })
                  }
                >
                  Remove offline copy
                </button>
                {book.format === "mobi" && (
                  <button
                    disabled={!online}
                    onClick={() => work(() => download(true))}
                  >
                    Download converted EPUB
                  </button>
                )}
              </div>
            </div>
          )}
        </>
      )}
      {edit && (
        <div className="modal-backdrop">
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-title"
          >
            <h2 id="edit-title">Book details</h2>
            <label>
              Title
              <input value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label>
              Author
              <input
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
              />
            </label>
            <label>
              Categories, separated by commas
              <input
                value={categories}
                onChange={(e) => setCategories(e.target.value)}
              />
            </label>
            {book.suggestions.length > 0 && (
              <div>
                <p>Suggested categories</p>
                <div className="chips">
                  {book.suggestions.map((c) => (
                    <button
                      key={c}
                      onClick={() =>
                        setCategories(
                          [
                            ...new Set([
                              ...categories
                                .split(",")
                                .map((s) => s.trim())
                                .filter(Boolean),
                              c,
                            ]),
                          ].join(", "),
                        )
                      }
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="actions">
              <button onClick={() => setEdit(false)}>Cancel</button>
              <button
                className="primary"
                disabled={busy || !title.trim()}
                onClick={() =>
                  work(async () => {
                    await api(`books/${book.id}`, {
                      method: "PATCH",
                      body: JSON.stringify({
                        title,
                        author,
                        categories: categories
                          .split(",")
                          .map((s) => s.trim())
                          .filter(Boolean),
                      }),
                    });
                    await onRefresh();
                    setEdit(false);
                  })
                }
              >
                Save details
              </button>
            </div>
          </section>
        </div>
      )}
      {note && (
        <dialog
          ref={noteDialog}
          className="modal note-editor"
          aria-labelledby="note-title"
          aria-describedby="note-context"
          onCancel={(event) => {
            if (busy) event.preventDefault();
            else setNote(undefined);
          }}
        >
          <header className="note-editor-heading">
            <div>
              <h2 id="note-title">{note.id ? "Edit note" : "Add note"}</h2>
              <p id="note-context">{noteContext}</p>
            </div>
            <button
              className="icon-button"
              aria-label="Close note"
              title="Close note"
              disabled={busy}
              onClick={() => setNote(undefined)}
            >
              <X size={18} />
            </button>
          </header>
          {noteExcerpt && (
            <blockquote className="note-editor-excerpt">
              {noteExcerpt}
            </blockquote>
          )}
          <label htmlFor="reader-note-text">Your note</label>
          <textarea
            id="reader-note-text"
            autoFocus
            aria-label="Note text"
            rows={5}
            placeholder="Write your thoughts…"
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            maxLength={20000}
          />
          {noteError && (
            <p className="error" role="alert">
              {noteError}
            </p>
          )}
          <footer className="note-editor-footer">
            <span>{noteText.length.toLocaleString()} / 20,000</span>
            <div className="actions">
              <button disabled={busy} onClick={() => setNote(undefined)}>
                Cancel
              </button>
              <button
                className="primary"
                disabled={busy || !noteText.trim()}
                onClick={() =>
                  work(async () => {
                    setNoteError("");
                    try {
                      await mutate({
                        id: crypto.randomUUID(),
                        kind: "note",
                        annotationId: note.id || crypto.randomUUID(),
                        target: note.target,
                        version: note.version,
                        text: noteText,
                        baseRevision: note.revision,
                        deleted: false,
                      });
                      setNote(undefined);
                    } catch (error) {
                      setNoteError(String(error));
                      throw error;
                    }
                  })
                }
              >
                {busy ? "Saving…" : "Save note"}
              </button>
            </div>
          </footer>
        </dialog>
      )}
    </section>
  );
}
