import type { TokenUsage } from "@/lib/token-usage";

export function TokenUsageTotals({ usage }: { usage: TokenUsage }) {
  return (
    <div className="token-usage-totals">
      <dl>
        <div>
          <dt>Input tokens</dt>
          <dd>{usage.input.toLocaleString()}</dd>
        </div>
        <div>
          <dt>Output tokens</dt>
          <dd>{usage.output.toLocaleString()}</dd>
        </div>
        <div>
          <dt>Total tokens</dt>
          <dd>{usage.total.toLocaleString()}</dd>
        </div>
        <div>
          <dt>Recorded attempts</dt>
          <dd>{usage.attempts.toLocaleString()}</dd>
        </div>
      </dl>
      {usage.unavailable > 0 && (
        <p className="muted">
          Usage unavailable for {usage.unavailable.toLocaleString()} attempt(s).
          Totals include reported tokens only.
        </p>
      )}
    </div>
  );
}
