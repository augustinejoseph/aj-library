"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useReaderPreference, haptic } from "@/lib/reader-preferences";
import { loadDictionary } from "@/lib/dictionary";
import { definitionLanguages } from "@/lib/definition-languages";
import { uploadFile } from "@/lib/upload";
import { ThemePicker, themes, type Theme } from "./theme-picker";
import { SelectDropdown } from "./dropdown";
import { AppLink } from "./app-link";
import { bookPath, bookViews, navigate } from "@/lib/routes";
import { signIn, signOut } from "next-auth/react";
import { AppLauncher } from "@ajoseph/app-launcher";
import {
  BookOpen,
  Plus,
  Search,
  ArrowDownWideNarrow,
  Library,
  Bookmark,
  Trash2,
  CloudDownload,
  LogOut,
  LoaderCircle,
  WifiOff,
  RefreshCw,
  Settings,
  ChevronLeft,
  PanelLeftClose,
  Menu,
  Clock,
  CheckCheck,
} from "lucide-react";
import {
  api,
  cacheAsset,
  local,
  mergeBooks,
  clearPrivate,
  sync,
  saveMutation,
  deleteLocalBook,
  type CachedBook,
} from "@/lib/offline";
import { validateUpload } from "@/lib/model";
import { BookView } from "./book-view";
import { BookAI } from "./book-ai";
import { InstallApp } from "./install-app";
import { ModelPicker } from "./model-picker";
import { TokenUsageTotals } from "./token-usage";
import type { TokenUsage } from "@/lib/token-usage";
import type { ModelOption } from "@/lib/model-options";
export function LibraryApp() {
  const [dictionaryStatus, setDictionaryStatus] = useState("");
  const [haptics, setHaptics] = useReaderPreference("haptics", true);
  const [definitionLanguage, setDefinitionLanguage] = useReaderPreference(
    "definition-language",
    "English",
  );
  useEffect(() => {
    const feedback = (event: MouseEvent) => {
      if (
        (event.target as HTMLElement).closest(
          "button:not(:disabled), a, summary",
        )
      )
        haptic();
    };
    document.addEventListener("click", feedback);
    return () => document.removeEventListener("click", feedback);
  }, []);
  const pathname = usePathname();
  const params = useSearchParams();
  const parts = pathname.split("/");
  const selected = parts[1] === "books" ? parts[2] : null;
  const tab = bookViews.find((view) => view === parts[3]) || "read";
  const category = params.get("category") || "";
  const query = params.get("q") || "";
  const sort = params.get("sort") || "newest";
  const filter = ["all", "reading", "saved", "unread", "finished"].includes(
    params.get("filter") || "",
  )
    ? params.get("filter")!
    : "all";
  const detailsOpen = parts[3] === "details";
  const settingsOpen = pathname === "/settings";
  useEffect(() => {
    if (
      (!selected || tab !== "read" || detailsOpen) &&
      document.fullscreenElement
    )
      void document.exitFullscreen().catch(() => {});
  }, [selected, tab, detailsOpen]);
  const libraryQuery = new URLSearchParams();
  if (sort !== "newest") libraryQuery.set("sort", sort);
  if (category) libraryQuery.set("category", category);
  if (query) libraryQuery.set("q", query);
  if (filter !== "all") libraryQuery.set("filter", filter);
  const suffix = libraryQuery.size ? `?${libraryQuery}` : "";
  const libraryHref = `/${suffix}`;
  const setSelected = (id: string | null) =>
    navigate(id ? `${bookPath(id)}${suffix}` : libraryHref);
  const updateFilter = (updates: Record<string, string>, replace = false) => {
    const next = new URLSearchParams(libraryQuery);
    for (const [key, value] of Object.entries(updates)) {
      if (value && value !== "all") next.set(key, value);
      else next.delete(key);
    }
    navigate(next.size ? `/?${next}` : "/", replace);
  };
  const setCategory = (value: string) => updateFilter({ category: value });
  const setFilter = (value: string) => updateFilter({ filter: value });
  const setQuery = (value: string) => updateFilter({ q: value }, true);
  const [libraryLoaded, setLibraryLoaded] = useState(false);
  const [session, setSession] = useState<"loading" | "signed-out" | "ready">(
      "loading",
    ),
    [email, setEmail] = useState(""),
    [books, setBooks] = useState<CachedBook[]>([]),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [online, setOnline] = useState(true),
    [busy, setBusy] = useState(false),
    [model, setModel] = useState(""),
    [modelOptions, setModelOptions] = useState<ModelOption[]>([]);
  const [lastReadId, setLastReadId] = useReaderPreference("last-read-book", "");
  useEffect(() => {
    if (selected && tab === "read" && !detailsOpen) setLastReadId(selected);
  }, [selected, tab, detailsOpen]);
  const lastRead =
    books.find((book) => book.id === lastReadId) ||
    [...books]
      .filter((book) => book.state.progress.original?.location)
      .sort((a, b) =>
        (b.state.progress.original?.locationAt || "").localeCompare(
          a.state.progress.original?.locationAt || "",
        ),
      )[0];
  useEffect(() => {
    if (session !== "ready") return;
    let active = true;
    setDictionaryStatus("Downloading dictionaries for offline reading…");
    void Promise.allSettled(definitionLanguages.map(loadDictionary)).then(
      (results) => {
        if (!active) return;
        const failed = definitionLanguages.filter(
          (_, index) => results[index].status === "rejected",
        );
        setDictionaryStatus(
          failed.length
            ? `Connect to finish downloading: ${failed.join(", ")}.`
            : "English and Malayalam dictionaries ready for offline reading.",
        );
      },
    );
    return () => {
      active = false;
    };
  }, [session, online]);
  useEffect(() => {
    if (definitionLanguage !== "English" && definitionLanguage !== "Malayalam")
      setDefinitionLanguage("English");
  }, [definitionLanguage]);
  const [usage, setUsage] = useState<TokenUsage>();
  const [bookToolbarTarget, setBookToolbarTarget] =
    useState<HTMLDivElement | null>(null);
  const [bookMenuTarget, setBookMenuTarget] = useState<HTMLDivElement | null>(
    null,
  );
  const [isMobile, setIsMobile] = useState(false);
  const [theme, setTheme] = useState<Theme>("white");
  const [keepAwake, setKeepAwake] = useState(false);
  const [wakeSupported, setWakeSupported] = useState(false);
  useEffect(() => {
    setWakeSupported("wakeLock" in navigator);
    setKeepAwake(localStorage.getItem("aj-library-keep-awake") === "true");
  }, []);
  function changeKeepAwake(value: boolean) {
    setKeepAwake(value);
    localStorage.setItem("aj-library-keep-awake", String(value));
  }
  const changeTheme = (value: Theme) => {
    setTheme(value);
    document.documentElement.dataset.theme = value;
    try {
      localStorage.setItem("aj-library-theme", value);
    } catch {}
  };
  useEffect(() => {
    try {
      const saved = localStorage.getItem("aj-library-theme");
      if (themes.includes(saved as Theme)) changeTheme(saved as Theme);
    } catch {}
  }, []);
  useEffect(() => {
    const color = {
      white: "#ffffff",
      paper: "#faf1df",
      dark: "#202526",
      amoled: "#000000",
    }[theme];
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", color);
    document
      .querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')
      ?.setAttribute(
        "content",
        theme === "dark" || theme === "amoled"
          ? "black-translucent"
          : "default",
      );
  }, [theme]);
  const [signingIn, setSigningIn] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{
    label: string;
    percent?: number;
  } | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const refreshPending = useRef<Promise<void> | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function refresh() {
    if (refreshPending.current) return refreshPending.current;
    setSyncing(true);
    const pending = (async () => {
      await sync();
      const remote = await api<CachedBook[]>("books");
      setBooks(await mergeBooks(remote));
      setLibraryLoaded(true);
    })();
    refreshPending.current = pending;
    try {
      await pending;
    } finally {
      refreshPending.current = null;
      setSyncing(false);
    }
  }
  useEffect(() => {
    const mobile = window.matchMedia("(max-width: 760px)");
    const updateMobile = () => setIsMobile(mobile.matches);
    updateMobile();
    setSidebarCollapsed(mobile.matches);
    mobile.addEventListener("change", updateMobile);
    let mounted = true;
    (async () => {
      const db = await local();
      if (localStorage.getItem("aj-library-signout-pending")) {
        await clearPrivate();
        try {
          if (navigator.onLine) {
            await signOut({ redirect: false });
            localStorage.removeItem("aj-library-signout-pending");
          }
        } catch {}
        if (mounted) setSession("signed-out");
        return;
      }
      try {
        const r = await fetch("/api/auth/session");
        if (!r.ok) throw new Error("Unable to check session");
        const s = await r.json();
        if (!s.user?.email) {
          await clearPrivate();
          if (mounted) setSession("signed-out");
          return;
        }
        const previous = await db.get("meta", "owner");
        if (previous && previous !== s.user.email) await clearPrivate();
        await db.put("meta", s.user.email, "owner");
        await db.put("meta", s.user.name || "", "owner-name");
        const cached = await db.getAll("books");
        if (mounted) {
          setBooks(cached);
          setLibraryLoaded(true);
          setEmail(s.user.email);
          setName(s.user.name || "");
          setSession("ready");
        }
        await refresh();
      } catch (e) {
        const owner = await db.get("meta", "owner");
        if (owner) {
          if (mounted) {
            setEmail(owner);
            setName((await db.get("meta", "owner-name")) || "");
            setBooks(await db.getAll("books"));
            setLibraryLoaded(true);
            setSession("ready");
            setOnline(navigator.onLine);
            setMessage("Showing saved library. Connect to sync changes.");
          }
        } else if (mounted) {
          setSession("signed-out");
          setError(
            navigator.onLine
              ? "Unable to connect. Please try signing in again."
              : "You’re offline. Connect to sign in or open a saved library.",
          );
        }
      }
    })().catch(() => {
      if (mounted) {
        setSession("signed-out");
        setError(
          "Unable to open device storage. Please enable browser storage and try again.",
        );
      }
    });
    const cleared = () => {
      setBooks([]);
      setSelected(null);
      setSession("signed-out");
    };
    window.addEventListener("aj-library-cleared", cleared);
    const channel =
      typeof BroadcastChannel !== "undefined"
        ? new BroadcastChannel("aj-library-auth")
        : undefined;
    if (channel) channel.onmessage = cleared;
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production")
      void navigator.serviceWorker
        .register("/sw.js", { updateViaCache: "none" })
        .catch(() => {});
    const on = () => {
        setOnline(true);
        void refresh().catch((e) => setError(e.message));
      },
      off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    setOnline(navigator.onLine);
    return () => {
      mounted = false;
      mobile.removeEventListener("change", updateMobile);
      window.removeEventListener("aj-library-cleared", cleared);
      channel?.close();
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  const activeImportIds = books
    .filter((book) => book.processing)
    .map((book) => book.id)
    .join("|");
  const clientJobIds = books
    .filter(
      (book) =>
        book.processing && (!book.backgroundImport || book.status === "ready"),
    )
    .map((book) => book.id)
    .join("|");
  useEffect(() => {
    if (session !== "ready" || !online || !clientJobIds) return;
    let stopped = false;
    let pending = false;
    let timer: ReturnType<typeof setTimeout>;
    async function advance() {
      if (stopped || pending) return;
      clearTimeout(timer);
      pending = true;
      let delay = 15000;
      try {
        if (document.hidden) return;
        for (const id of clientJobIds.split("|")) {
          if (stopped) break;
          const result = await api<{ busy: boolean; resumeAt?: string }>(
            `books/${id}/process`,
            {
              method: "POST",
            },
          );
          delay = result.resumeAt
            ? Math.max(
                1000,
                Math.min(
                  60000,
                  new Date(result.resumeAt).getTime() - Date.now(),
                ),
              )
            : result.busy
              ? 5000
              : 1000;
          if (!stopped) await refresh();
        }
      } catch (error) {
        if (!stopped)
          setError(
            error instanceof Error
              ? error.message
              : "Processing paused; reopen the app to resume",
          );
      } finally {
        pending = false;
        if (!stopped) timer = setTimeout(advance, delay);
      }
    }
    void advance();
    document.addEventListener("visibilitychange", advance);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", advance);
    };
  }, [session, online, clientJobIds]);
  useEffect(() => {
    if (session !== "ready" || !online || !activeImportIds) return;
    let stopped = false;
    let pending = false;
    async function poll() {
      if (document.hidden || pending) return;
      pending = true;
      try {
        const updates = await Promise.all(
          activeImportIds
            .split("|")
            .map((id) => api<CachedBook>(`books/${id}/status`)),
        );
        if (stopped) return;
        const merged = new Map(
          (await mergeBooks(updates, false)).map((book) => [book.id, book]),
        );
        if (!stopped)
          setBooks((current) =>
            current.map((book) => merged.get(book.id) || book),
          );
      } catch {
        /* The regular refresh displays connection errors. */
      } finally {
        pending = false;
      }
    }
    void poll();
    const timer = setInterval(() => void poll(), 3000);
    document.addEventListener("visibilitychange", poll);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [session, online, activeImportIds]);
  useEffect(() => {
    if (session !== "ready" || !online) return;
    const timer = setInterval(() => {
      if (!document.hidden) void refresh().catch(() => {});
    }, 60000);
    return () => clearInterval(timer);
  }, [session, online]);
  async function bookmarkBook(book: CachedBook) {
    const old = book.state.annotations.find(
      (a) =>
        a.kind === "bookmark" &&
        a.target === "book" &&
        a.version === "original" &&
        !a.deleted,
    );
    const updated = await saveMutation(book.id, {
      id: crypto.randomUUID(),
      kind: "bookmark",
      annotationId: old?.id || crypto.randomUUID(),
      version: "original",
      target: "book",
      text: book.title,
      baseRevision: old?.revision || 0,
      deleted: !!old,
    });
    setBooks((current) =>
      current.map((entry) => (entry.id === book.id ? updated : entry)),
    );
    if (online) {
      await sync();
      setBooks(await (await local()).getAll("books"));
    }
  }
  async function deleteBook(book: CachedBook) {
    await api(`books/${book.id}`, { method: "DELETE" });
    await deleteLocalBook(book.id);
    setBooks((current) => current.filter((entry) => entry.id !== book.id));
  }
  async function upload(file?: File) {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      validateUpload(file.name, file.size);
      setMessage("");
      setUploadProgress({ label: "Preparing book…" });
      const hash = Array.from(
        new Uint8Array(
          await crypto.subtle.digest("SHA-256", await file.arrayBuffer()),
        ),
      )
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
      const result = await api<{
        book: CachedBook;
        uploadUrl?: string;
        mime?: string;
        duplicate?: boolean;
      }>("books", {
        method: "POST",
        body: JSON.stringify({ name: file.name, size: file.size, hash }),
      });
      if (result.uploadUrl) {
        setUploadProgress({ label: "Uploading book", percent: 0 });
        await uploadFile(result.uploadUrl, file, result.mime!, (percent) =>
          setUploadProgress({ label: "Uploading book", percent }),
        );
        setUploadProgress({ label: "Finishing upload…" });
        await api(`books/${result.book.id}/finalize`, { method: "POST" });
      }
      // The selected file is already the original; quota failures must not undo an upload.
      try {
        await cacheAsset(`${result.book.id}:original`, file);
      } catch {
        /* The reader can download it later if browser storage is full. */
      }
      await refresh();
      setSelected(result.book.id);
      setMessage(
        result.duplicate
          ? "This book is already in your library."
          : result.book.backgroundImport
            ? "Book uploaded. Processing will continue even if you close this tab."
            : "Book uploaded. Keep the app open until extraction finishes.",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      setUploadProgress(null);
      if (input.current) input.current.value = "";
    }
  }
  async function login() {
    setSigningIn(true);
    setError("");
    try {
      if (localStorage.getItem("aj-library-signout-pending")) {
        await signOut({ redirect: false });
        localStorage.removeItem("aj-library-signout-pending");
      }
      await signIn("google");
    } catch {
      setError("Connect to the internet to sign in.");
    } finally {
      setSigningIn(false);
    }
  }
  async function logout() {
    localStorage.setItem("aj-library-signout-pending", "true");
    setSession("loading");
    await clearPrivate();
    setBooks([]);
    setSelected(null);
    setSession("signed-out");
    try {
      await signOut({ redirect: false });
      localStorage.removeItem("aj-library-signout-pending");
    } catch {
      setMessage(
        "Device data cleared. Connect to finish signing out of the server session.",
      );
    }
  }
  function openSettings() {
    navigate(`/settings${suffix}`);
  }
  function closeSettings() {
    navigate(libraryHref);
  }
  useEffect(() => {
    if (!settingsOpen || session !== "ready" || !online) return;
    setUsage(undefined);
    let active = true;
    (async () => {
      try {
        const s = await api<{ model: string; usage?: TokenUsage }>("settings");
        if (active) {
          setModel(s.model);
          setUsage(s.usage);
        }
        const options = await api<ModelOption[]>("models");
        if (active) setModelOptions(options);
      } catch (e) {
        if (active) setError(String(e));
      }
    })();
    return () => {
      active = false;
    };
  }, [settingsOpen, session, online]);
  const chosen = books.find((b) => b.id === selected);
  const categories = [...new Set(books.flatMap((b) => b.categories))].sort();
  const bookStatus = (b: CachedBook) =>
    b.state.progress.original?.finished
      ? "finished"
      : b.state.progress.original?.furthest ||
          Object.values(b.state.progress).some((p) => p.completed.length)
        ? "reading"
        : "unread";
  const visible = books
    .filter(
      (b) =>
        (!category || b.categories.includes(category)) &&
        `${b.title} ${b.author}`.toLowerCase().includes(query.toLowerCase()) &&
        (filter === "all" ||
          filter === bookStatus(b) ||
          (filter === "saved" &&
            b.state.annotations.some(
              (a) => !a.deleted && a.kind === "bookmark",
            ))),
    )
    .sort((a, b) => {
      if (sort === "title") return a.title.localeCompare(b.title);
      if (sort === "author")
        return (
          a.author.localeCompare(b.author) || a.title.localeCompare(b.title)
        );
      const order = a.createdAt.localeCompare(b.createdAt);
      return sort === "oldest" ? order : -order;
    });
  const sidebarControls = (
    <div className="header-actions">
      <button className="sidebar-setting" onClick={openSettings}>
        <Settings size={16} />
        Settings
      </button>
      <InstallApp showLabel />
    </div>
  );
  const appLauncher = (
    <AppLauncher
      iconOnly
      currentApp="library"
      registryUrl={process.env.NEXT_PUBLIC_AJ_REGISTRY_URL || undefined}
      allowLocalhost={
        process.env.NODE_ENV === "development" &&
        process.env.NEXT_PUBLIC_AJ_LOCAL_DEVELOPMENT === "true"
      }
    />
  );
  if (session === "loading")
    return (
      <main className="welcome">
        <BookOpen size={40} />
        <p>Opening your library…</p>
      </main>
    );
  if (session === "signed-out")
    return (
      <main className="welcome">
        <div className="login-apps">{appLauncher}</div>
        <div className="wordmark">
          <BookOpen /> AJ Library
        </div>
        <h1>Welcome to AJ Library</h1>
        <button
          className="primary"
          onClick={login}
          disabled={signingIn}
          aria-busy={signingIn}
        >
          {signingIn && <LoaderCircle size={17} className="sync-spin" />}
          {signingIn ? "Connecting to Google…" : "Continue with Google"}
        </button>
        <InstallApp />
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </main>
    );
  return (
    <div className={`app-shell${sidebarCollapsed ? " sidebar-collapsed" : ""}`}>
      {!sidebarCollapsed && (
        <button
          className="sidebar-backdrop"
          aria-label="Close sidebar from outside"
          onClick={() => setSidebarCollapsed(true)}
        />
      )}
      <aside
        className="sidebar"
        id="library-sidebar"
        inert={sidebarCollapsed}
        onClick={(event) => {
          if ((event.target as Element).closest("button, a"))
            setSidebarCollapsed(true);
        }}
      >
        <AppLink className="wordmark plain" href={libraryHref}>
          <span className="brand-icon">
            <BookOpen size={21} />
          </span>
          <span>AJ Library</span>
        </AppLink>
        <button
          className="icon-button mobile-sidebar-close"
          aria-label="Close sidebar"
          onClick={() => setSidebarCollapsed(true)}
        >
          <PanelLeftClose size={20} />
        </button>
        <nav>
          <button
            className={!selected && filter === "all" ? "active" : ""}
            onClick={() => {
              updateFilter({ filter: "all", category: "" });
            }}
          >
            <Library size={18} />
            All books<span>{books.length}</span>
          </button>
          <button
            className={filter === "reading" ? "active" : ""}
            onClick={() => {
              setFilter("reading");
            }}
          >
            <BookOpen size={18} />
            Reading now
          </button>
          <button
            className={filter === "saved" ? "active" : ""}
            onClick={() => {
              setFilter("saved");
            }}
          >
            <Bookmark size={18} />
            Bookmarked
          </button>
          <button
            className={filter === "unread" ? "active" : ""}
            onClick={() => setFilter("unread")}
          >
            <Clock size={18} /> To read
          </button>
          <button
            className={filter === "finished" ? "active" : ""}
            onClick={() => setFilter("finished")}
          >
            <CheckCheck size={18} /> Have read
          </button>
        </nav>
        {categories.length > 0 && (
          <>
            <p className="nav-label">CATEGORIES</p>
            <nav>
              {categories.map((c) => (
                <button
                  key={c}
                  className={category === c ? "active" : ""}
                  onClick={() => {
                    setCategory(category === c ? "" : c);
                  }}
                >
                  <span className="category-dot" />
                  {c}
                </button>
              ))}
            </nav>
          </>
        )}
        <div className="app-menu-items book-actions">
          <div id="book-menu-actions" ref={setBookMenuTarget} />
        </div>
        <div className="sidebar-bottom">
          {sidebarControls}
          <div className="owner">
            <span>{(name || email)[0]?.toUpperCase()}</span>
            <small>{name || email.split("@")[0]}</small>
            <button
              className="icon-button"
              aria-label="Sign out and clear offline data"
              title="Sign out and clear offline data"
              onClick={logout}
            >
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <button
            className="icon-button sidebar-toggle"
            aria-label={
              sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"
            }
            aria-expanded={!sidebarCollapsed}
            aria-controls="library-sidebar"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
          >
            <Menu size={24} />
          </button>
          {isMobile && selected && (
            <AppLink
              className="mobile-reader-back"
              href={libraryHref}
              aria-label="Back to library"
            >
              <ChevronLeft size={17} />
              Back to library
            </AppLink>
          )}
          {isMobile && selected && (
            <div className="mobile-book-toolbar" ref={setBookToolbarTarget} />
          )}
          {!selected && (
            <h1 className="library-title">
              {
                {
                  all: "Books & documents",
                  reading: "Reading now",
                  saved: "Bookmarked",
                  unread: "To read",
                  finished: "Have read",
                }[filter]
              }
            </h1>
          )}
          <nav className="breadcrumbs" aria-label="Breadcrumb">
            {chosen && (
              <>
                <AppLink href={libraryHref} aria-label="Back to all books">
                  <ChevronLeft size={16} />
                </AppLink>
                <span className="breadcrumb-title">{chosen.title}</span>
              </>
            )}
          </nav>

          <div>
            {!online && (
              <span className="badge">
                <WifiOff size={14} />
                Offline
              </span>
            )}
            <button
              className="icon-button"
              aria-label={syncing ? "Syncing library" : "Sync library"}
              aria-busy={syncing}
              disabled={!online || syncing}
              onClick={() => refresh().catch((e) => setError(e.message))}
            >
              <RefreshCw
                size={17}
                className={syncing ? "sync-spin" : undefined}
              />
            </button>
            {appLauncher}
          </div>
        </header>
        {uploadProgress && (
          <div className="upload-progress" role="status">
            <span>{uploadProgress.label}</span>
            <small>
              {uploadProgress.percent === undefined
                ? ""
                : `${uploadProgress.percent}%`}
            </small>
            <progress
              aria-label="Book upload progress"
              max={100}
              value={uploadProgress.percent}
            />
          </div>
        )}
        {error && (
          <div className="notice error" role="alert">
            {error}
            <button onClick={() => setError("")}>Dismiss</button>
          </div>
        )}
        {message && (
          <div className="notice" role="status">
            {message}
            <button onClick={() => setMessage("")}>Dismiss</button>
          </div>
        )}
        {selected && !chosen && libraryLoaded ? (
          <section className="empty-state">
            <h1>Book unavailable</h1>
            <p>
              This book is not in your library or has not been saved on this
              device.
            </p>
            <AppLink href={libraryHref}>All books</AppLink>
          </section>
        ) : selected && !chosen ? (
          <p className="notice">Opening book…</p>
        ) : chosen && detailsOpen ? (
          <section className="document-details">
            <h1>About document</h1>
            <BookTile
              book={chosen}
              online={online}
              status={bookStatus(chosen)}
              href={`${bookPath(chosen.id)}?immersive=1&from=details${suffix ? `&${libraryQuery}` : ""}`}
              details
              onBookmark={() => bookmarkBook(chosen)}
              onDelete={() => deleteBook(chosen)}
              onError={setError}
            />
            <AppLink
              className="primary document-read"
              href={`${bookPath(chosen.id)}?immersive=1&from=details${suffix ? `&${libraryQuery}` : ""}`}
            >
              Read book
            </AppLink>
            <AppLink
              className="document-read"
              href={`${bookPath(chosen.id, "highlights")}?from=details${libraryQuery.size ? `&${libraryQuery}` : ""}`}
            >
              Show all highlights
            </AppLink>
            <BookAI
              key={chosen.id}
              book={chosen}
              online={online}
              onRefresh={refresh}
              onError={setError}
              onCards={(preview) =>
                navigate(
                  `${bookPath(chosen.id, "cards")}?from=details${preview ? `&preview=${encodeURIComponent(preview)}` : ""}${libraryQuery.size ? `&${libraryQuery}` : ""}`,
                )
              }
            />
            <dl>
              <dt>Author</dt>
              <dd>{chosen.author || "Unknown author"}</dd>
              <dt>Genres</dt>
              <dd>{chosen.categories.join(", ") || "Uncategorized"}</dd>
              {typeof chosen.metadata.description === "string" && (
                <>
                  <dt>Description</dt>
                  <dd>{chosen.metadata.description}</dd>
                </>
              )}
              {typeof chosen.metadata.language === "string" && (
                <>
                  <dt>Document language</dt>
                  <dd>{chosen.metadata.language}</dd>
                </>
              )}
              <dt>Reading progress</dt>
              <dd>
                {Math.round(
                  (chosen.state.progress.original?.furthest || 0) * 100,
                )}
                % · {bookStatus(chosen)}
              </dd>
              <dt>File format and size</dt>
              <dd>
                {chosen.format.toUpperCase()} ·{" "}
                {(chosen.size / 1048576).toFixed(1)} MB
              </dd>
              <dt>Added to library</dt>
              <dd>{new Date(chosen.createdAt).toLocaleDateString()}</dd>
              <dt>File identifier</dt>
              <dd className="document-hash">{chosen.hash}</dd>
            </dl>
          </section>
        ) : chosen ? (
          <BookView
            backHref={
              params.get("from") === "details"
                ? `${bookPath(chosen.id, "details")}${suffix}`
                : libraryHref
            }
            mobile={isMobile}
            theme={theme}
            onThemeChange={changeTheme}
            menuTarget={bookMenuTarget}
            toolbarTarget={bookToolbarTarget}
            key={chosen.id}
            book={chosen}
            online={online}
            keepAwake={keepAwake}
            onKeepAwakeChange={changeKeepAwake}
            tab={tab}
            previewVersion={params.get("preview") || undefined}
            onTabChange={(view, preview) => {
              const query = new URLSearchParams(window.location.search);
              if (view === "cards") {
                if (preview) query.set("preview", preview);
                else query.delete("preview");
              }
              navigate(`${bookPath(chosen.id, view)}?${query}`);
            }}
            sectionNumber={Number(params.get("section")) || undefined}
            onChange={async () => {
              setBooks(await (await local()).getAll("books"));
            }}
            onRefresh={refresh}
            onError={setError}
          />
        ) : (
          <section className="shelf">
            <div className="library-tools">
              <div
                className={`library-search${searchOpen || query ? " search-open" : ""}`}
              >
                {isMobile && (
                  <button
                    className="icon-button search-toggle"
                    aria-label="Search library"
                    aria-expanded={searchOpen || !!query}
                    onClick={() => {
                      setSearchOpen(true);
                      requestAnimationFrame(() => searchInput.current?.focus());
                    }}
                  >
                    <Search size={17} />
                  </button>
                )}
                <label className="search">
                  <Search size={17} />
                  <input
                    ref={searchInput}
                    onBlur={() => {
                      if (!query) setSearchOpen(false);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") {
                        setQuery("");
                        setSearchOpen(false);
                        event.currentTarget.blur();
                      }
                    }}
                    aria-label="Search titles and authors"
                    placeholder="Search your library"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
              </div>
              <SelectDropdown
                className="sort-control"
                label="Sort books"
                value={sort}
                icon={<ArrowDownWideNarrow size={18} />}
                onChange={(value) =>
                  updateFilter({ sort: value === "newest" ? "" : value })
                }
                options={[
                  { value: "newest", label: "Newest first" },
                  { value: "oldest", label: "Oldest first" },
                  { value: "title", label: "Title A–Z" },
                  { value: "author", label: "Author A–Z" },
                ]}
              />
            </div>
            <div className="book-grid">
              {visible.map((b) => (
                <BookTile
                  key={b.id}
                  book={b}
                  online={online}
                  onBookmark={() => bookmarkBook(b)}
                  onDelete={() => deleteBook(b)}
                  onError={setError}
                  status={bookStatus(b)}
                  href={`${bookPath(b.id)}${suffix}`}
                />
              ))}
            </div>
          </section>
        )}
      </main>
      {!selected && !settingsOpen && lastRead && (
        <AppLink
          className="primary floating-continue"
          href={`${bookPath(lastRead.id)}?immersive=1`}
          title={`Continue ${lastRead.title}`}
          aria-label="Continue reading"
        >
          <BookOpen size={22} />
        </AppLink>
      )}
      {!selected && !settingsOpen && (
        <button
          className="primary floating-add"
          aria-label="Add a book"
          title="Add a book"
          disabled={!online || busy}
          onClick={() => input.current?.click()}
        >
          <Plus size={28} />
        </button>
      )}
      <input
        hidden
        ref={input}
        type="file"
        accept=".pdf,.epub,.mobi"
        onChange={(e) => upload(e.target.files?.[0])}
      />
      {settingsOpen && (
        <div className="modal-backdrop">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-title"
            className="modal settings-modal"
          >
            <h2 id="settings-title">Settings</h2>
            <h3>Reading preferences</h3>
            <div className="theme-setting">
              <span>Reading theme</span>
              <ThemePicker value={theme} onChange={changeTheme} />
              <small className="muted">
                Applies across the app and is saved on this device.
              </small>
            </div>
            <label className="wake-setting">
              <input
                type="checkbox"
                checked={keepAwake}
                disabled={!wakeSupported}
                onChange={(event) => changeKeepAwake(event.target.checked)}
              />
              Keep screen awake in fullscreen
            </label>
            {!wakeSupported && (
              <small className="muted">
                Screen wake lock is unavailable in this browser.
              </small>
            )}
            <label className="wake-setting">
              <input
                type="checkbox"
                checked={haptics}
                onChange={(event) => setHaptics(event.target.checked)}
              />{" "}
              Haptic feedback
            </label>
            <small className="muted">
              Vibration on supported devices and browsers.
            </small>
            <div className="theme-setting">
              <span>Meaning language</span>
              <SelectDropdown
                label="Meaning language"
                value={definitionLanguage}
                onChange={setDefinitionLanguage}
                options={definitionLanguages.map((language) => ({
                  value: language,
                  label: language,
                }))}
              />
            </div>
            <small className="muted">
              English and Malayalam dictionaries download automatically and are
              saved on this device for offline reading. Switch languages in the
              reader’s dictionary tabs. No definition API calls.
            </small>
            <small className="muted">
              English: historical Webster’s definitions. Malayalam:{" "}
              <a
                href="https://olam.in/p/open/enml"
                target="_blank"
                rel="noreferrer"
              >
                Olam
              </a>
              ,{" "}
              <a href="/dictionaries/ODbL.txt" target="_blank" rel="noreferrer">
                ODbL 1.0
              </a>
              .
            </small>
            {dictionaryStatus && <p role="status">{dictionaryStatus}</p>}
            <h3>AI preferences</h3>
            <p className="muted">
              Choose your default provider and model. Requests use the
              configured Groq API key. You can change the model before each
              generation.
            </p>
            <section
              aria-label="Total token usage"
              className="settings-token-usage"
            >
              <h3>Total token usage</h3>
              {!online ? (
                <p className="muted">Connect to view current token usage.</p>
              ) : usage ? (
                <TokenUsageTotals usage={usage} />
              ) : (
                <p className="muted">Token usage is not available yet.</p>
              )}
              <p className="muted">
                Across books currently in your library, including all versions,
                summaries, and retries.
              </p>
            </section>
            <ModelPicker
              model={model}
              models={modelOptions}
              onChange={setModel}
            />
            <div className="actions">
              <button onClick={() => closeSettings()}>Close</button>
              <button
                className="primary"
                disabled={!online || !model.trim()}
                onClick={async () => {
                  try {
                    await api("settings", {
                      method: "PUT",
                      body: JSON.stringify({ model }),
                    });
                    closeSettings();
                  } catch (e) {
                    setError(String(e));
                  }
                }}
              >
                Save settings
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
function BookTile({
  book,
  status,
  href,
  online,
  onBookmark,
  onDelete,
  onError,
  details = false,
}: {
  details?: boolean;
  online: boolean;
  onBookmark: () => Promise<void>;
  onDelete: () => Promise<void>;
  onError: (message: string) => void;
  book: CachedBook;
  status: string;
  href: string;
}) {
  const readParams = new URLSearchParams(href.split("?")[1]);
  readParams.set("immersive", "1");
  if (details) readParams.set("from", "details");
  const readHref = `${bookPath(book.id)}?${readParams}`;
  const [cover, setCover] = useState("");
  const deleteDialog = useRef<HTMLDialogElement>(null);
  const [deleteError, setDeleteError] = useState("");
  async function confirmDelete() {
    setWorking(true);
    setDeleteError("");
    try {
      await onDelete();
      deleteDialog.current?.close();
    } catch (error) {
      setDeleteError(String(error));
    } finally {
      setWorking(false);
    }
  }
  const [working, setWorking] = useState(false);
  const bookmarked = book.state.annotations.some(
    (a) =>
      a.kind === "bookmark" &&
      a.target === "book" &&
      a.version === "original" &&
      !a.deleted,
  );
  async function act(action: () => Promise<void>) {
    setWorking(true);
    try {
      await action();
    } catch (error) {
      onError(String(error));
    } finally {
      setWorking(false);
    }
  }
  useEffect(() => {
    let url = "",
      alive = true;
    (async () => {
      const db = await local();
      let blob = await db.get("assets", `${book.id}:cover`);
      if (!blob && navigator.onLine && book.status !== "uploading") {
        try {
          const { url: signed } = await api<{ url: string }>(
            `books/${book.id}/file?kind=cover`,
          );
          const r = await fetch(signed);
          if (r.ok) {
            blob = await r.blob();
            if (!alive) return;
            await cacheAsset(`${book.id}:cover`, blob);
          }
        } catch {}
      }
      if (blob && alive) {
        url = URL.createObjectURL(blob);
        setCover(url);
      }
    })();
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [book.id, book.status]);
  const progress = Math.round(
    (book.state.progress.original?.furthest || 0) * 100,
  );
  return (
    <article className="book-card">
      <div className="book-tile">
        <a
          className="book-cover-link"
          href={readHref}
          aria-label={`Read ${book.title}`}
          onClick={(event) => {
            if (
              event.button !== 0 ||
              event.metaKey ||
              event.ctrlKey ||
              event.shiftKey ||
              event.altKey
            )
              return;
            event.preventDefault();
            if (document.fullscreenEnabled && !document.fullscreenElement)
              void document.documentElement
                .requestFullscreen({ navigationUI: "hide" })
                .catch(() => {});
            navigate(readHref);
          }}
        >
          <div
            className={`book-cover tone-${parseInt(book.hash.slice(0, 2), 16) % 5}`}
          >
            {cover ? (
              <img
                src={cover}
                alt={`Cover of ${book.title}`}
                onError={() => setCover("")}
              />
            ) : (
              <>
                <span>{book.author}</span>
                <strong>{book.title}</strong>
                <BookOpen size={28} />
              </>
            )}
            <span className="format">{book.format.toUpperCase()}</span>
          </div>
        </a>
        <AppLink
          className="book-description"
          href={details ? href : href.replace(/\/read(?=\?|$)/, "/details")}
          aria-label={details ? `Read ${book.title}` : book.title}
        >
          <h3>{book.title}</h3>
          <p>{book.author || "Unknown author"}</p>
          <small>
            {book.format.toUpperCase()} ·{" "}
            {book.size >= 1048576
              ? `${(book.size / 1048576).toFixed(1)} MB`
              : `${Math.max(1, Math.round(book.size / 1024))} kB`}
            <span className={`status ${status}`}>
              {book.status === "ready" ? status : book.status}
            </span>
          </small>
        </AppLink>
      </div>
      <div className="book-meta">
        <div className="book-card-actions">
          {book.cached && (
            <span role="img" aria-label="Saved offline" title="Saved offline">
              <CloudDownload size={16} />
            </span>
          )}

          <button
            aria-label={bookmarked ? "Remove book bookmark" : "Bookmark book"}
            title={bookmarked ? "Remove bookmark" : "Bookmark book"}
            aria-pressed={bookmarked}
            disabled={working}
            onClick={() => void act(onBookmark)}
          >
            <Bookmark size={17} fill={bookmarked ? "currentColor" : "none"} />
          </button>
          <button
            aria-label="Delete book"
            title={online ? "Delete book" : "Connect to delete book"}
            disabled={!online || working}
            onClick={() => {
              setDeleteError("");
              deleteDialog.current?.showModal();
            }}
          >
            <Trash2 size={17} />
          </button>
        </div>
      </div>
      <div className="book-progress">
        <div
          className="progress-track"
          role="progressbar"
          aria-label={`Reading progress for ${book.title}`}
          aria-valuenow={progress}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <span className="progress-fill" style={{ width: `${progress}%` }} />
          <i className="progress-marker" style={{ left: `${progress}%` }} />
        </div>
        <span className="progress-percentage">{progress}%</span>
      </div>
      <dialog
        ref={deleteDialog}
        className="modal delete-confirmation"
        aria-labelledby={`delete-title-${book.id}`}
        aria-describedby={`delete-description-${book.id}`}
      >
        <h2 id={`delete-title-${book.id}`}>Delete book?</h2>
        <p id={`delete-description-${book.id}`}>
          “{book.title}” and its notes, bookmarks and reading progress will be
          permanently deleted.
        </p>
        {deleteError && (
          <p role="alert" className="error">
            {deleteError}
          </p>
        )}
        <div className="actions">
          <button
            autoFocus
            disabled={working}
            onClick={() => deleteDialog.current?.close()}
          >
            Cancel
          </button>
          <button
            className="danger"
            disabled={working}
            onClick={() => void confirmDelete()}
          >
            {working ? "Deleting…" : "Delete book"}
          </button>
        </div>
      </dialog>
    </article>
  );
}
