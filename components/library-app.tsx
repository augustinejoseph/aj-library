"use client";
import { useEffect, useRef, useState } from "react";
import { signIn, signOut } from "next-auth/react";
import { AppLauncher } from "@ajoseph/app-launcher";
import {
  BookOpen,
  Plus,
  Search,
  Library,
  Layers,
  Bookmark,
  LogOut,
  WifiOff,
  RefreshCw,
  Upload,
  Settings,
} from "lucide-react";
import {
  api,
  cacheAsset,
  local,
  mergeBooks,
  clearPrivate,
  sync,
  type CachedBook,
} from "@/lib/offline";
import { validateUpload } from "@/lib/model";
import { BookView } from "./book-view";
export function LibraryApp() {
  const [session, setSession] = useState<"loading" | "signed-out" | "ready">(
      "loading",
    ),
    [email, setEmail] = useState(""),
    [books, setBooks] = useState<CachedBook[]>([]),
    [selected, setSelected] = useState<string | null>(null),
    [query, setQuery] = useState(""),
    [category, setCategory] = useState(""),
    [filter, setFilter] = useState("all"),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [online, setOnline] = useState(true),
    [busy, setBusy] = useState(false),
    [settingsOpen, setSettingsOpen] = useState(false),
    [model, setModel] = useState("");
  const input = useRef<HTMLInputElement>(null);
  async function refresh() {
    await sync();
    const remote = await api<CachedBook[]>("books");
    setBooks(await mergeBooks(remote));
  }
  useEffect(() => {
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
        if (mounted) {
          setEmail(s.user.email);
          setSession("ready");
        }
        await refresh();
      } catch (e) {
        const owner = await db.get("meta", "owner");
        if (owner) {
          if (mounted) {
            setEmail(owner);
            setBooks(await db.getAll("books"));
            setSession("ready");
            setOnline(navigator.onLine);
            setMessage("Showing saved library. Connect to sync changes.");
          }
        } else if (mounted) {
          setSession("signed-out");
          setError(String(e));
        }
      }
    })();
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
      window.removeEventListener("aj-library-cleared", cleared);
      channel?.close();
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  useEffect(() => {
    if (session !== "ready" || !online) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function advance() {
      try {
        const cached = await (await local()).getAll("books");
        for (const book of cached.filter((b) => b.processing)) {
          if (stopped) break;
          await api(`books/${book.id}/process`, { method: "POST" });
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
        if (!stopped) timer = setTimeout(advance, 3000);
      }
    }
    void advance();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [session, online]);
  useEffect(() => {
    if (session !== "ready" || !online) return;
    const timer = setInterval(() => {
      void refresh().catch(() => {});
    }, 8000);
    return () => clearInterval(timer);
  }, [session, online]);
  async function upload(file?: File) {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      validateUpload(file.name, file.size);
      setMessage("Checking your book…");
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
        setMessage("Uploading original to your private library…");
        const r = await fetch(result.uploadUrl, {
          method: "PUT",
          body: file,
          headers: { "Content-Type": result.mime! },
        });
        if (!r.ok)
          throw new Error(
            "Upload failed. Check your R2 CORS configuration and retry.",
          );
        await api(`books/${result.book.id}/finalize`, { method: "POST" });
      }
      await refresh();
      setSelected(result.book.id);
      setMessage(
        result.duplicate
          ? "This book is already in your library."
          : "Book added. Extraction progresses while the app is open; AI generation starts only when you choose.",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }
  async function login() {
    try {
      if (localStorage.getItem("aj-library-signout-pending")) {
        await signOut({ redirect: false });
        localStorage.removeItem("aj-library-signout-pending");
      }
      await signIn("google");
    } catch {
      setError("Connect to the internet to sign in.");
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
  async function openSettings() {
    setSettingsOpen(true);
    try {
      const s = await api<{ model: string }>("settings");
      setModel(s.model);
    } catch (e) {
      setError(String(e));
    }
  }
  const chosen = books.find((b) => b.id === selected);
  const categories = [...new Set(books.flatMap((b) => b.categories))].sort();
  const bookStatus = (b: CachedBook) =>
    b.state.progress.original?.finished
      ? "finished"
      : b.state.progress.original?.furthest ||
          Object.values(b.state.progress).some((p) => p.completed.length)
        ? "reading"
        : "unread";
  const visible = books.filter(
    (b) =>
      (!category || b.categories.includes(category)) &&
      `${b.title} ${b.author}`.toLowerCase().includes(query.toLowerCase()) &&
      (filter === "all" ||
        filter === bookStatus(b) ||
        (filter === "saved" &&
          b.state.annotations.some(
            (a) => !a.deleted && a.kind === "bookmark",
          ))),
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
        <div className="wordmark">
          <BookOpen /> AJ Library
        </div>
        <h1>
          Make room
          <br />
          for more ideas.
        </h1>
        <p>
          Your books, a quieter reading space, and layered cards
          <br />
          that always lead back to the source.
        </p>
        <button className="primary" onClick={login}>
          Continue with Google
        </button>
        <small>Private access for the library owner.</small>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </main>
    );
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <button className="wordmark plain" onClick={() => setSelected(null)}>
          <span className="brand-icon">
            <BookOpen size={21} />
          </span>
          <span>
            AJ Library<small>READ. UNDERSTAND. KEEP.</small>
          </span>
        </button>
        <button
          className="primary add-book"
          disabled={!online || busy}
          onClick={() => input.current?.click()}
        >
          <Plus size={18} />
          {busy ? "Adding book…" : "Add a book"}
        </button>
        <p className="nav-label">YOUR SPACE</p>
        <nav>
          <button
            className={!selected && filter === "all" ? "active" : ""}
            onClick={() => {
              setSelected(null);
              setFilter("all");
              setCategory("");
            }}
          >
            <Library size={18} />
            All books<span>{books.length}</span>
          </button>
          <button
            className={filter === "reading" ? "active" : ""}
            onClick={() => {
              setSelected(null);
              setFilter("reading");
            }}
          >
            <BookOpen size={18} />
            Currently reading
          </button>
          <button
            className={filter === "saved" ? "active" : ""}
            onClick={() => {
              setSelected(null);
              setFilter("saved");
            }}
          >
            <Bookmark size={18} />
            Bookmarked
          </button>
        </nav>
        <p className="nav-label">CATEGORIES</p>
        <nav>
          {categories.length ? (
            categories.map((c) => (
              <button
                key={c}
                className={category === c ? "active" : ""}
                onClick={() => {
                  setSelected(null);
                  setCategory(category === c ? "" : c);
                }}
              >
                <span className="category-dot" />
                {c}
              </button>
            ))
          ) : (
            <p className="muted sidebar-hint">
              Categories will appear as you organize your books.
            </p>
          )}
        </nav>
        <div className="sidebar-bottom">
          <button
            onClick={async () => {
              setSettingsOpen(true);
              try {
                const s = await api<{ model: string }>("settings");
                setModel(s.model);
              } catch (e) {
                setError(String(e));
              }
            }}
          >
            <Settings size={17} />
            Settings
          </button>
          <AppLauncher
            currentApp="library"
            registryUrl={process.env.NEXT_PUBLIC_AJ_REGISTRY_URL || undefined}
            allowLocalhost={
              process.env.NODE_ENV === "development" &&
              process.env.NEXT_PUBLIC_AJ_LOCAL_DEVELOPMENT === "true"
            }
          />
          <div className="owner">
            <span>{email[0]?.toUpperCase()}</span>
            <small>{email}</small>
            <button
              aria-label="Sign out and clear offline data"
              onClick={logout}
            >
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <span>
            {chosen ? "Your library / Book" : "A little reading, every day."}
          </span>
          <div>
            {!online && (
              <span className="badge">
                <WifiOff size={14} />
                Offline
              </span>
            )}
            <button
              className="icon-button"
              aria-label="Sync library"
              disabled={!online}
              onClick={() => refresh().catch((e) => setError(e.message))}
            >
              <RefreshCw size={17} />
            </button>
            <button
              className="mobile-account"
              aria-label="AI settings"
              onClick={openSettings}
            >
              <Settings size={17} />
            </button>
            <button
              className="mobile-account"
              aria-label="Sign out and clear offline data"
              onClick={logout}
            >
              <LogOut size={17} />
            </button>
            <div className="mobile-account">
              <AppLauncher
                currentApp="library"
                registryUrl={
                  process.env.NEXT_PUBLIC_AJ_REGISTRY_URL || undefined
                }
                allowLocalhost={
                  process.env.NODE_ENV === "development" &&
                  process.env.NEXT_PUBLIC_AJ_LOCAL_DEVELOPMENT === "true"
                }
                iconOnly
              />
            </div>
            <span className="private-label">PRIVATE LIBRARY</span>
          </div>
        </header>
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
        {chosen ? (
          <BookView
            book={chosen}
            online={online}
            onBack={() => setSelected(null)}
            onChange={async () => {
              setBooks(await (await local()).getAll("books"));
            }}
            onRefresh={refresh}
            onError={setError}
          />
        ) : (
          <section className="shelf">
            <div className="page-heading">
              <div>
                <p className="eyebrow">YOUR NEXT GOOD IDEA IS IN HERE</p>
                <h1>
                  {category ||
                    (filter === "reading" && "Currently reading") ||
                    (filter === "saved" && "Bookmarked books") ||
                    "Your library"}
                </h1>
                <p className="muted">
                  Read the book. Explore the ideas. Keep what matters.
                </p>
              </div>
              <div className="stat">
                <strong>
                  {books.filter((b) => bookStatus(b) === "finished").length}
                </strong>
                <span>books finished</span>
              </div>
            </div>
            <div className="library-tools">
              <div className="tabs">
                {["all", "unread", "reading", "finished"].map((f) => (
                  <button
                    className={filter === f ? "selected" : ""}
                    key={f}
                    onClick={() => setFilter(f)}
                  >
                    {f === "all"
                      ? "All books"
                      : f[0].toUpperCase() + f.slice(1)}
                  </button>
                ))}
              </div>
              <label className="search">
                <Search size={17} />
                <input
                  aria-label="Search titles and authors"
                  placeholder="Search your library"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
            </div>
            <label className="category-filter">
              Category
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="">All categories</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <div className="book-grid">
              {visible.map((b) => (
                <BookTile
                  key={b.id}
                  book={b}
                  status={bookStatus(b)}
                  onClick={() => setSelected(b.id)}
                />
              ))}
              <button
                className="upload-tile"
                disabled={!online || busy}
                onClick={() => input.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (online && !busy) void upload(e.dataTransfer.files[0]);
                }}
              >
                <span>
                  <Plus size={28} />
                </span>
                <strong>Add your next book</strong>
                <small>PDF, EPUB, or MOBI · up to 100 MiB</small>
              </button>
            </div>
            {!books.length && (
              <div className="empty-explainer">
                <Layers size={25} />
                <div>
                  <h3>A whole book, more ways to read.</h3>
                  <p>
                    Add a book to read at your own pace, or generate
                    chapter-by-chapter cards with the arguments, examples, and
                    caveats behind each idea.
                  </p>
                </div>
              </div>
            )}
          </section>
        )}
      </main>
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
            className="modal"
          >
            <h2 id="settings-title">AI settings</h2>
            <p className="muted">
              Your default OpenRouter model. You can change it before each
              generation.
            </p>
            <label>
              Model ID
              <input
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="openai/gpt-4.1-mini"
              />
            </label>
            <div className="actions">
              <button onClick={() => setSettingsOpen(false)}>Close</button>
              <button
                className="primary"
                disabled={!online || !model.trim()}
                onClick={async () => {
                  try {
                    await api("settings", {
                      method: "PUT",
                      body: JSON.stringify({ model }),
                    });
                    setSettingsOpen(false);
                  } catch (e) {
                    setError(String(e));
                  }
                }}
              >
                Save model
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
  onClick,
}: {
  book: CachedBook;
  status: string;
  onClick: () => void;
}) {
  const [cover, setCover] = useState("");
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
    <button className="book-tile" onClick={onClick}>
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
      <h3>{book.title}</h3>
      <p>{book.author}</p>
      <div className="book-meta">
        <span className={`status ${status}`}>
          {book.status === "ready" ? status : book.status}
        </span>
        {book.cached && <small>Saved offline</small>}
      </div>
      {progress > 0 && (
        <div className="progress-track">
          <span style={{ width: `${progress}%` }} />
        </div>
      )}
    </button>
  );
}
