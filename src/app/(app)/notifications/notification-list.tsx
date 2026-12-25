"use client";

import { useOptimistic, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Boxes, CalendarClock, CircleAlert, PiggyBank, ReceiptText, Refrigerator, TimerOff, UserRound, Wrench, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import { formatDateTime } from "@/lib/dates";
import { markNotificationsRead } from "@/server/actions/household";
import type { NotificationDTO } from "@/server/services/notifications";

const ICONS: Record<string, LucideIcon> = {
  BILL_UPCOMING: ReceiptText,
  BILL_OVERDUE: CircleAlert,
  LOW_STOCK: Boxes,
  EXPIRING: TimerOff,
  SALARY_DUE: UserRound,
  WARRANTY_EXPIRY: Refrigerator,
  MAINTENANCE_DUE: Wrench,
  BUDGET: PiggyBank,
};

export function NotificationList({ notifications }: { notifications: NotificationDTO[] }) {
  return (
    <ul className="divide-y">
      {notifications.map((n) => (
        <NotificationRow key={n.id} notification={n} />
      ))}
    </ul>
  );
}

function NotificationRow({ notification: n }: { notification: NotificationDTO }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [read, setRead] = useOptimistic(n.read);
  const Icon = ICONS[n.type] ?? CalendarClock;
  return (
    <li>
      <button
        type="button"
        onClick={() =>
          startTransition(async () => {
            if (!read) {
              setRead(true);
              await markNotificationsRead({ id: n.id });
            }
            if (n.href) router.push(n.href);
          })
        }
        className="flex w-full items-start gap-3 px-4 py-3 text-left outline-none hover:bg-muted/60 focus-visible:bg-muted sm:px-5"
      >
        <span className={cn("grid size-9 shrink-0 place-items-center rounded-full bg-secondary text-muted-foreground", !read && "bg-accent text-accent-foreground")}>
          <Icon className="size-4.5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn("block", !read && "font-semibold")}>{n.title}</span>
          <span className="block text-[0.84rem] text-muted-foreground">{n.body}</span>
          <span className="mt-0.5 block text-[0.78rem] text-muted-foreground">{formatDateTime(n.at)}</span>
        </span>
        {!read && <span className="mt-2 size-2 shrink-0 rounded-full bg-primary"><span className="sr-only">Unread</span></span>}
      </button>
    </li>
  );
}
