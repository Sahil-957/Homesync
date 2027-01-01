"use client";

import { usePathname } from "next/navigation";
import { cn } from "cn";
import { TINT } from "./hues";
import { NAV, TOOLS } from "./nav-items";

/** The section's icon beside its page title, in the same colour as in the menu. */
export function SectionTile() {
  const pathname = usePathname();
  const section = [...NAV.flatMap((g) => g.items), ...TOOLS].find((i) => pathname === i.href || pathname.startsWith(`${i.href}/`));
  if (!section) return null;
  return (
    <span className={cn("grid size-11 shrink-0 place-items-center rounded-xl print:hidden", TINT[section.hue])}>
      <section.icon className="size-5.5" aria-hidden />
    </span>
  );
}
