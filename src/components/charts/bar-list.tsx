import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "cn";
import { FILL, type Hue } from "@/components/app/hues";
import { IconTile } from "@/components/app/primitives";

type Row = { name: string; amount: number; value: string; hint?: ReactNode; icon?: LucideIcon; hue?: Hue };

/** Ranked horizontal bars. The name and number are on each row, so nothing depends on colour. */
export function BarList({ rows }: { rows: Row[] }) {
  const max = Math.max(...rows.map((r) => r.amount), 1);
  return (
    <ul className="space-y-3">
      {rows.map(({ hue = "blue", ...r }) => (
        <li key={r.name} className="flex items-center gap-3">
          {r.icon && <IconTile icon={r.icon} hue={hue} />}
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate">
                {r.name}
                {r.hint && <span className="text-[0.8rem] text-muted-foreground"> · {r.hint}</span>}
              </span>
              <span className="shrink-0 font-medium tabular-nums">{r.value}</span>
            </div>
            <div className="h-2 rounded-full bg-secondary" aria-hidden>
              <div className={cn("h-full rounded-full", FILL[hue])} style={{ width: `${Math.max(2, (r.amount / max) * 100)}%` }} />
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
