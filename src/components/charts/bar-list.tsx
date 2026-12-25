import type { ReactNode } from "react";

/** Ranked horizontal bars. The number on each row is the label, so nothing depends on colour. */
export function BarList({ rows }: { rows: { name: string; amount: number; value: string; hint?: ReactNode }[] }) {
  const max = Math.max(...rows.map((r) => r.amount), 1);
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.name}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate">
              {r.name}
              {r.hint && <span className="text-[0.8rem] text-muted-foreground"> · {r.hint}</span>}
            </span>
            <span className="shrink-0 font-medium tabular-nums">{r.value}</span>
          </div>
          <div className="h-1.5 rounded-full bg-secondary" aria-hidden>
            <div className="h-full rounded-full bg-series-1" style={{ width: `${Math.max(1.5, (r.amount / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
