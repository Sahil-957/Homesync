import { cn } from "cn";

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={cn("size-7 shrink-0", className)} aria-hidden>
      <rect width="48" height="48" rx="13" className="fill-primary" />
      <g fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth="3.6" stroke="#ffffff">
        <path d="M10 24.5 24 12l14 12.5" />
        <path d="M14 23v11.5a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V23" />
        <path d="m19 28.4 3.7 3.6 6.6-7" stroke="#ffd45c" />
      </g>
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5 font-semibold tracking-tight", className)}>
      <LogoMark />
      HomeSync
    </span>
  );
}
