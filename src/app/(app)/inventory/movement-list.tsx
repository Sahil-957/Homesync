import Link from "next/link";
import { cn } from "cn";
import { MOVEMENT_TYPES } from "@/lib/constants";
import { formatDateTime } from "@/lib/dates";
import { formatQty } from "@/lib/units";
import type { MovementDTO } from "@/server/services/inventory";

export function MovementList({ movements, showItem }: { movements: MovementDTO[]; showItem?: boolean }) {
  return (
    <ul className="divide-y">
      {movements.map((m) => (
        <li key={m.id} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">
              {showItem ? <Link href={`/inventory/${m.itemId}`} className="hover:underline">{m.itemName}</Link> : MOVEMENT_TYPES[m.type]}
            </p>
            <p className="truncate text-[0.82rem] text-muted-foreground">
              {[showItem && MOVEMENT_TYPES[m.type], m.reason, m.by, formatDateTime(m.at)].filter(Boolean).join(" · ")}
            </p>
          </div>
          {m.purchaseId && <Link href={`/purchases/${m.purchaseId}`} className="text-[0.82rem] text-primary hover:underline">Bill</Link>}
          <div className="text-right tabular-nums">
            <p className={cn("font-semibold", m.delta > 0 && "text-ink-green")}>
              {m.delta > 0 ? "+" : "−"}
              {formatQty(Math.abs(m.delta), m.unit)}
            </p>
            <p className="text-[0.8rem] text-muted-foreground">{formatQty(m.balance, m.unit)} left</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
