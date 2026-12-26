import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronRight, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import { FILL, nameHue, personHue, TINT, type Hue } from "./hues";
import { SectionTile } from "./section-tile";

export function PageHeader({ title, description, children }: { title: string; description?: ReactNode; children?: ReactNode }) {
  return (
    <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        <SectionTile />
        <div className="min-w-0">
          <h1 className="text-2xl leading-tight font-semibold tracking-tight">{title}</h1>
          {description && <p className="mt-0.5 max-w-prose text-sm text-muted-foreground">{description}</p>}
        </div>
      </div>
      {children && <div className="flex shrink-0 flex-wrap items-center gap-2 print:hidden">{children}</div>}
    </header>
  );
}

export function Panel({
  title,
  description,
  action,
  children,
  className,
  flush = false,
}: {
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Lets rows and tables run edge to edge. */
  flush?: boolean;
}) {
  return (
    <section className={cn("min-w-0 rounded-xl border bg-card shadow-card print:break-inside-avoid print:shadow-none", className)}>
      {title && (
        <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-3 sm:px-5">
          <div className="min-w-0">
            <h2 className="text-[0.95rem] leading-snug font-semibold">{title}</h2>
            {description && <p className="mt-0.5 text-[0.8rem] text-muted-foreground">{description}</p>}
          </div>
          {action && <div className="shrink-0 print:hidden">{action}</div>}
        </div>
      )}
      <div className={cn(!flush && "px-4 pb-4 sm:px-5 sm:pb-5", !flush && !title && "pt-4 sm:pt-5", flush && title && "border-t")}>{children}</div>
    </section>
  );
}

export function PanelLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  return (
    <Link href={href} className={cn("-my-1 inline-flex items-center gap-0.5 rounded-md py-1 text-[0.8rem] font-medium text-primary hover:underline", className)}>
      {children}
      <ChevronRight className="size-3.5" aria-hidden />
    </Link>
  );
}

export function EmptyState({ icon: Icon, title, children, action }: { icon: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <span className="mb-3 grid size-11 place-items-center rounded-full bg-accent text-accent-foreground">
        <Icon className="size-5" aria-hidden />
      </span>
      <h3 className="font-medium">{title}</h3>
      {children && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{children}</p>}
      {action && <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

export type Tone = "neutral" | "good" | "warn" | "bad";
const TONES: Record<Tone, string> = {
  neutral: "bg-secondary text-secondary-foreground",
  good: "bg-tint-green text-ink-green",
  warn: "bg-warning-soft text-warning-soft-foreground",
  bad: "bg-danger-soft text-danger-soft-foreground",
};

export function Pill({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex h-5.5 shrink-0 items-center gap-1 rounded-full px-2 text-[0.72rem] font-medium whitespace-nowrap", TONES[tone], className)}>
      {children}
    </span>
  );
}

/** The icon at the start of a list row, in the colour of its section or category. */
export function IconTile({ icon: Icon, hue = "slate" }: { icon: LucideIcon; hue?: Hue }) {
  return (
    <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg", TINT[hue])}>
      <Icon className="size-4.5" aria-hidden />
    </span>
  );
}

/** A round initial for a store or a person. The name is always written next to it. */
export function Initial({ name, hue = nameHue(name), className }: { name: string; hue?: Hue; className?: string }) {
  return (
    <span className={cn("grid size-9 shrink-0 place-items-center rounded-full text-sm font-semibold", TINT[hue], className)} aria-hidden>
      {[...name.trim()][0]?.toUpperCase()}
    </span>
  );
}

/** Each person keeps one colour everywhere, set by their place in the household's member list. */
export const personColor = (members: { id: string }[], id: string) => FILL[personHue(members, id)];

export function PersonDot({ members, id }: { members: { id: string }[]; id: string }) {
  return <span className={cn("inline-block size-2 shrink-0 rounded-full", personColor(members, id))} aria-hidden />;
}

/** A label and value stacked, for summary strips. */
export function Figure({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "bad" | "warn" }) {
  return (
    <div className="min-w-0">
      <dt className="text-[0.8rem] text-muted-foreground">{label}</dt>
      <dd className={cn("mt-0.5 text-xl font-semibold tracking-tight tabular-nums", tone === "bad" && "text-destructive", tone === "warn" && "text-warning")}>{value}</dd>
      {hint && <dd className="mt-0.5 text-[0.8rem] text-muted-foreground">{hint}</dd>}
    </div>
  );
}

export function FigureStrip({ children }: { children: ReactNode }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-4 rounded-xl border bg-card px-4 py-4 shadow-card sm:px-5 lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none">
      {children}
    </dl>
  );
}

/** Proportion of a limit. Colour changes only when it means something. */
export function Meter({ value, max, label }: { value: number; max: number; label: string }) {
  const ratio = max > 0 ? value / max : 0;
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.min(100, Math.round(ratio * 100))}
      className="h-2 overflow-hidden rounded-full bg-secondary"
    >
      <div
        className={cn("h-full rounded-full", ratio >= 1 ? "bg-destructive" : ratio >= 0.85 ? "bg-warning-fill" : "bg-series-1")}
        style={{ width: `${Math.min(100, ratio * 100)}%` }}
      />
    </div>
  );
}

/** Tabs that are links, so views can be bookmarked and work with the back button. */
export function LinkTabs({ tabs, current }: { tabs: { href: string; label: string; value: string; count?: number }[]; current: string }) {
  return (
    <nav className="-mx-4 flex gap-1 overflow-x-auto border-b px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 print:hidden">
      {tabs.map((tab) => (
        <Link
          key={tab.value}
          href={tab.href}
          aria-current={tab.value === current ? "page" : undefined}
          className={cn(
            "-mb-px inline-flex h-10 shrink-0 items-center gap-1.5 border-b-2 border-transparent px-3 text-sm font-medium text-muted-foreground hover:text-foreground",
            tab.value === current && "border-primary text-foreground",
          )}
        >
          {tab.label}
          {tab.count !== undefined && tab.count > 0 && (
            <span className={cn("rounded-full bg-secondary px-1.5 text-[0.7rem] tabular-nums", tab.value === current && "bg-accent text-accent-foreground")}>{tab.count}</span>
          )}
        </Link>
      ))}
    </nav>
  );
}

export function Notice({ tone = "neutral", children }: { tone?: "neutral" | "warn"; children: ReactNode }) {
  return <p className={cn("rounded-lg px-3 py-2 text-[0.82rem]", tone === "warn" ? "bg-warning-soft text-warning-soft-foreground" : "bg-muted text-muted-foreground")}>{children}</p>;
}
