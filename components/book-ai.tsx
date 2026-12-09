"use client";
import { useEffect, useState } from "react";
import { Layers } from "lucide-react";
import { ModelPicker } from "./model-picker";
import { api, type CachedBook } from "@/lib/offline";
import type { Run } from "@/lib/schema";
import {
  tokenUsage,
  sectionTokenUsage,
  type TokenAttempt,
} from "@/lib/token-usage";
import { TokenUsageTotals } from "./token-usage";
type Attempt = TokenAttempt & {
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

export function BookAI({
  book,
  online,
  onRefresh,
  onError,
  onCards,
}: {
  book: CachedBook;
  online: boolean;
  onRefresh: () => Promise<void>;
  onError: (message: string) => void;
  onCards: (previewVersion?: string) => void;
}) {
  const [history, setHistory] = useState<History[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [setup, setSetup] = useState(false);
  const [model, setModel] = useState("");
  const [modelOptions, setModelOptions] = useState<
    { id: string; name: string }[]
  >([]);
  const [quote, setQuote] = useState<Quote>();
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [aiAvailable, setAiAvailable] = useState(false);
  const version = book.activeVersion || "";
  const activeRun = history.find((run) =>
    ["queued", "running"].includes(run.status),
  );
  const latest = activeRun || history[0];
  const selected = history.find((run) => run.id === version);
  const usage = tokenUsage(history.flatMap((run) => run.attempts));
  async function historyRefresh() {
    setHistory(await api<History[]>(`books/${book.id}/runs`));
  }
  async function work(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (!online) return;
    let alive = true;
    const refresh = async () => {
      try {
        const runs = await api<History[]>(`books/${book.id}/runs`);
        if (alive) {
          setHistory(runs);
          setLoaded(true);
        }
      } catch (error) {
        if (alive) onError(String(error));
      }
    };
    void refresh();
    void api<{ model: string; aiEnabled?: boolean }>("settings")
      .then((settings) => {
        if (alive) {
          setModel(settings.model);
          setAiAvailable(settings.aiEnabled !== false);
          setSettingsLoaded(true);
        }
      })
      .catch((error) => {
        if (alive) onError(String(error));
      });
    void api<{ id: string; name: string }[]>("models")
      .then((models) => {
        if (alive) setModelOptions(models);
      })
      .catch(() => {});
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 5000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [book.id, online]);
  return (
    <section className="book-ai" aria-label="AI idea cards">
      <div className="section-heading">
        <h2>AI idea cards</h2>
        <span className="badge" role="status">
          {!online
            ? "Offline · status unavailable"
            : !loaded
              ? "Loading AI status…"
              : latest
                ? {
                    queued: "Queued",
                    running: "Generating",
                    done: "Ready",
                    failed: "Failed",
                    cancelled: "Cancelled",
                  }[latest.status] || latest.status
                : "Not generated"}
        </span>
      </div>
      <section className="book-token-usage" aria-label="Book token usage">
        <h3>Book token usage</h3>
        {!online ? (
          <p className="muted">Connect to view current token usage.</p>
        ) : !loaded ? (
          <p className="muted">Loading token usage…</p>
        ) : (
          <>
            <TokenUsageTotals usage={usage} />
            <p className="muted">
              Across all versions, including summaries and retries.
            </p>
            {history.some((run) => run.attempts.length > 0) && (
              <details className="section-token-usage">
                <summary>Usage by section</summary>
                <p className="muted">
                  Sections sent together share one usage row. Repeated attempts
                  for the same passage are combined.
                </p>
                {history
                  .filter((run) => run.attempts.length > 0)
                  .map((run) => (
                    <div key={run.id}>
                      <h4>
                        Version {run.id.slice(0, 8)} · {run.model}
                      </h4>
                      <div
                        className="token-usage-table"
                        role="region"
                        aria-label={`Section token usage for version ${run.id.slice(0, 8)}`}
                        tabIndex={0}
                      >
                        <table>
                          <thead>
                            <tr>
                              <th scope="col">Section</th>
                              <th scope="col">Input</th>
                              <th scope="col">Output</th>
                              <th scope="col">Total</th>
                              <th scope="col">Attempts</th>
                            </tr>
                          </thead>
                          <tbody>
                            {sectionTokenUsage(run.attempts, run.total).map(
                              (section) => (
                                <tr key={section.key}>
                                  <th scope="row">
                                    {section.title}
                                    {section.sectionIds.length > 1 && (
                                      <small>
                                        {section.sectionIds.length} source
                                        sections processed together
                                      </small>
                                    )}
                                    {section.usage.unavailable > 0 && (
                                      <small>Some usage unavailable</small>
                                    )}
                                  </th>
                                  <td>
                                    {section.usage.input.toLocaleString()}
                                  </td>
                                  <td>
                                    {section.usage.output.toLocaleString()}
                                  </td>
                                  <td>
                                    {section.usage.total.toLocaleString()}
                                  </td>
                                  <td>{section.usage.attempts}</td>
                                </tr>
                              ),
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ))}
              </details>
            )}
          </>
        )}
      </section>
      {book.status !== "ready" && (
        <p className="muted">
          Generation is available once the book finishes importing.
        </p>
      )}
      {!online && (
        <p className="muted">
          Connect to generate cards or manage AI processing.
        </p>
      )}
      {selected && (
        <p className="muted">
          Selected version: {selected.model} ·{" "}
          {new Date(selected.createdAt).toLocaleDateString()}
        </p>
      )}
      {activeRun && (
        <div aria-live="polite">
          <p>
            {activeRun.completed} / {activeRun.total} sections completed
          </p>
          <progress
            aria-label="AI generation progress"
            value={activeRun.completed}
            max={Math.max(1, activeRun.total)}
          />
          <p className="muted">{activeRun.model}</p>
          {activeRun.completed >= activeRun.total && (
            <p>Preparing chapter and book summaries…</p>
          )}
          {activeRun.resumeAt && (
            <p role="status">
              Quota pause · resumes after{" "}
              {new Date(activeRun.resumeAt).toLocaleString()} while the app is
              open.
            </p>
          )}
          {activeRun.completed > 0 && (
            <button onClick={() => onCards(activeRun.id)} disabled={!online}>
              View generated cards
            </button>
          )}
          <button
            disabled={!online || busy}
            onClick={() =>
              work(async () => {
                await api(`books/${book.id}/runs/${activeRun.id}/cancel`, {
                  method: "POST",
                });
                await historyRefresh();
                await onRefresh();
              })
            }
          >
            Cancel remaining work
          </button>
        </div>
      )}
      {latest?.error && !activeRun?.resumeAt && (
        <p className="error" role="alert">
          {latest.error}
        </p>
      )}
      <div className="actions">
        {version && (
          <button
            onClick={() => onCards()}
            disabled={!online && !book.versions?.[version]}
          >
            View idea cards
          </button>
        )}
        {!activeRun && (
          <button
            className="primary"
            disabled={
              !online ||
              !loaded ||
              busy ||
              !aiAvailable ||
              book.status !== "ready"
            }
            onClick={() => {
              setSetup(!setup);
              setQuote(undefined);
            }}
            aria-expanded={setup}
          >
            {setup
              ? "Close generation setup"
              : history.some((run) => run.status === "done")
                ? "Generate new version"
                : "Generate idea cards"}
          </button>
        )}
        {latest?.status === "failed" && !activeRun && (
          <button
            disabled={!online || busy || !aiAvailable}
            onClick={() =>
              work(async () => {
                await api(`books/${book.id}/runs/${latest.id}/retry`, {
                  method: "POST",
                });
                await historyRefresh();
                await onRefresh();
              })
            }
          >
            Retry unfinished sections
          </button>
        )}
      </div>
      <div className="generation-box" hidden={!setup || !!activeRun}>
        <Layers size={26} />
        <h2>Read deeper, one idea at a time.</h2>
        <p>
          Chapter-led cards cover ideas, arguments, examples, and caveats. Every
          card links back to your book.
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
          disabled={
            !online ||
            busy ||
            !model.trim() ||
            !aiAvailable ||
            !loaded ||
            !!activeRun ||
            book.status !== "ready"
          }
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
                <dt>Groq free plan</dt>
                <dd>US${quote.estimate.cost.toFixed(4)}</dd>
              </div>
              <div>
                <dt>Processing sections</dt>
                <dd>{quote.total}</dd>
              </div>
            </dl>
            <p className="muted">
              Approximate tokens include summaries. Free-plan quotas still
              apply; generation pauses and resumes when quota is available. Use
              a Groq free account; these estimates do not cover paid plans.
              Vercel, database, and storage charges are separate. Estimate
              expires in 15 minutes.
            </p>
            <button
              className="primary"
              disabled={
                busy ||
                !online ||
                !aiAvailable ||
                !!activeRun ||
                book.status !== "ready"
              }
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
        Processing runs through this app’s requests. Keep the app open to
        continue; saved work resumes when reopened.
      </p>
      {settingsLoaded && !aiAvailable && (
        <p className="coverage-warning">
          AI processing is disabled in app settings.
        </p>
      )}
      <details className="ai-history">
        <summary>Generation history &amp; versions</summary>
        {history.length === 0 && (
          <p className="muted">
            No generations yet. Importing a book never starts AI automatically.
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
                {run.completed} / {run.total} processing sections completed
              </p>
              <div className="progress-track">
                <span
                  style={{
                    width: `${(run.completed / Math.max(1, run.total)) * 100}%`,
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
                {run.attempts.some((a) => a.input === null || a.output === null)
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
                        await api(`books/${book.id}/runs/${run.id}/cancel`, {
                          method: "POST",
                        });
                        await historyRefresh();
                      })
                    }
                  >
                    Cancel remaining work
                  </button>
                )}
                {run.status === "failed" && (
                  <button
                    disabled={!online || busy || !aiAvailable || !!activeRun}
                    onClick={() =>
                      work(async () => {
                        await api(`books/${book.id}/runs/${run.id}/retry`, {
                          method: "POST",
                        });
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
                        await api(`books/${book.id}/runs/${run.id}/activate`, {
                          method: "POST",
                        });
                        await onRefresh();
                        onCards();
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
      </details>
    </section>
  );
}
