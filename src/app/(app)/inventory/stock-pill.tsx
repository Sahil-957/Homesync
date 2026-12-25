import { Pill } from "@/components/app/primitives";
import type { ItemDTO } from "@/server/services/inventory";

export function StockPill({ item, today }: { item: ItemDTO; today: string }) {
  if (item.status === "OUT") return <Pill tone="bad">Out of stock</Pill>;
  if (item.expiring) return <Pill tone={item.expiryDate! < today ? "bad" : "warn"}>{item.expiryDate! < today ? "Expired" : "Expiring soon"}</Pill>;
  if (item.status === "LOW") return <Pill tone="warn">Running low</Pill>;
  return null;
}
