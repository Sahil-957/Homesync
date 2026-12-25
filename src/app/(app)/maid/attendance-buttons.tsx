"use client";

import { useOptimistic, useTransition } from "react";
import { toast } from "sonner";
import { cn } from "cn";
import { ATTENDANCE } from "@/lib/constants";
import { markAttendance } from "@/server/actions/home";

type Status = keyof typeof ATTENDANCE;

/** One tap to mark a day. Tapping the current status again clears it. */
export function AttendanceButtons({ staffId, date, status, compact }: { staffId: string; date: string; status: Status | null; compact?: boolean }) {
  const [pending, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic(status);
  const choices: Status[] = compact ? ["PRESENT", "ABSENT", "LEAVE"] : ["PRESENT", "ABSENT", "LEAVE", "HOLIDAY"];
  return (
    <div className={cn("grid gap-1 rounded-lg bg-secondary p-1", compact ? "grid-cols-3" : "grid-cols-4")} role="group" aria-label="Attendance">
      {choices.map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={shown === value}
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const next = shown === value ? null : value;
              setShown(next);
              const result = await markAttendance({ staffId, date, status: next ?? undefined });
              if (!result.ok) toast.error(result.error);
            })
          }
          className={cn(
            "h-9 rounded-md px-2.5 text-[0.8rem] font-medium text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:h-7",
            shown === value && "bg-card text-foreground shadow-sm",
            shown === value && value === "ABSENT" && "text-destructive",
            shown === value && value === "PRESENT" && "text-primary",
          )}
        >
          {ATTENDANCE[value]}
        </button>
      ))}
    </div>
  );
}
