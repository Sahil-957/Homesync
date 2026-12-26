"use client";

import { useOptimistic, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Boxes, CalendarClock, CircleAlert, PiggyBank, ReceiptText, Refrigerator, TimerOff, UserRound, Wrench, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import type { Hue } from "@/components/app/hues";
import { IconTile } from "@/components/app/primitives";
import { formatDateTime } from "@/lib/dates";
import { markNotificationsRead } from "@/server/actions/household";
import type { NotificationDTO } from "@/server/services/notifications";

const STYLES: Record<string, { icon: LucideIcon; hue: Hue }> = {
  BILL_UPCOMING: { icon: ReceiptText, hue: "orange" },
  BILL_OVERDUE: { icon: CircleAlert, hue: "orange" },
  LOW_STOCK: { icon: Boxes, hue: "cyan" },
  EXPIRING: { icon: TimerOff, hue: "violet" },
  SALARY_DUE: { icon: UserRound, hue: "pink" },
  WARRANTY_EXPIRY: { icon: Refrigerator, hue: "violet" },
  MAINTENANCE_DUE: { icon: Wrench, hue: "orange" },
  BUDGET: { icon: PiggyBank, hue: "pink" },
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
  const { icon, hue } = STYLES[n.type] ?? { icon: CalendarClock, hue: "green" };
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
        <IconTile icon={icon} hue={read ? "slate" : hue} />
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
