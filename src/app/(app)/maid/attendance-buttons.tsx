"use client";

import { useOptimistic, useTransition } from "react";
import { toast } from "sonner";
import { cn } from "cn";
import { VISIT_KEYS, type AttendanceStatus, type DayMarks, type Visit } from "@/lib/attendance";
import { ATTENDANCE, VISITS } from "@/lib/constants";
import { markAttendance } from "@/server/actions/home";

/** The same meanings as the attendance calendar, in solid colour. */
const SELECTED: Record<AttendanceStatus, string> = {
  PRESENT: "bg-ink-green text-white shadow-sm",
  ABSENT: "bg-destructive text-white shadow-sm",
  LEAVE: "bg-warning text-white shadow-sm",
  HOLIDAY: "bg-card text-foreground shadow-sm",
};

type Props = { staffId: string; date: string; marks: DayMarks; visitsPerDay: number };

/** One tap to mark a visit from the dashboard: morning and evening, or the whole day for someone who comes once. */
export function AttendanceButtons({ marks, visitsPerDay, ...props }: Props) {
  if (visitsPerDay === 1) {
    return <Choices {...props} compact visits={VISIT_KEYS} status={marks.MORNING === marks.EVENING ? marks.MORNING : null} label="Attendance" />;
  }
  return (
    <div className="w-full space-y-2 sm:w-auto">
      {VISIT_KEYS.map((visit) => (
        <div key={visit} className="flex items-center gap-3">
          <span className="w-14 shrink-0 text-[0.82rem] text-muted-foreground" aria-hidden>{VISITS[visit]}</span>
          <div className="min-w-0 flex-1"><Choices {...props} compact visits={[visit]} status={marks[visit]} label={`${VISITS[visit]} attendance`} /></div>
        </div>
      ))}
    </div>
  );
}

/** The choices for one visit on its own card. Null is someone who comes once, so it marks the whole day. */
export function VisitAttendance({ staffId, date, marks, visit }: { staffId: string; date: string; marks: DayMarks; visit: Visit | null }) {
  const status = visit ? marks[visit] : marks.MORNING === marks.EVENING ? marks.MORNING : null;
  return <Choices staffId={staffId} date={date} visits={visit ? [visit] : VISIT_KEYS} status={status} label={visit ? `${VISITS[visit]} attendance` : "Attendance"} />;
}

/** Tapping the current status again clears it. */
function Choices({ staffId, date, visits, status, label, compact }: { staffId: string; date: string; visits: Visit[]; status: AttendanceStatus | null; label: string; compact?: boolean }) {
  const [pending, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic(status);
  const choices: AttendanceStatus[] = compact ? ["PRESENT", "ABSENT", "LEAVE"] : ["PRESENT", "ABSENT", "LEAVE", "HOLIDAY"];
  return (
    <div className={cn("grid gap-1 rounded-lg bg-secondary p-1", compact ? "grid-cols-3" : "grid-cols-4")} role="group" aria-label={label}>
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
              const result = await markAttendance({ staffId, date, visits: Object.fromEntries(visits.map((visit) => [visit, next])) });
              if (!result.ok) toast.error(result.error);
            })
          }
          className={cn(
            "h-9 rounded-md text-[0.8rem] font-medium text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:h-7",
            compact ? "px-2.5" : "px-1",
            shown === value ? SELECTED[value] : "hover:text-foreground",
          )}
        >
          {ATTENDANCE[value]}
        </button>
      ))}
    </div>
  );
}
