import type { Metadata } from "next";
import Link from "next/link";
import { Bell, CheckCheck, History } from "lucide-react";
import { EmptyState, LinkTabs, PageHeader, Panel, PanelLink } from "@/components/app/primitives";
import { ActionButton } from "@/components/forms/action-button";
import { Button } from "@/components/ui/button";
import { formatDate, formatDateTime, todayISO } from "@/lib/dates";
import { oneOf, pick, type SearchParams } from "@/lib/search-params";
import { markNotificationsRead } from "@/server/actions/household";
import { requirePageCtx } from "@/server/context";
import { countUnread, listActivity, listNotifications, type ActivityDTO } from "@/server/services/notifications";
import { NotificationList } from "./notification-list";

export const metadata: Metadata = { title: "Notifications" };

const PAGE = 50;

export default async function NotificationsPage({ searchParams }: { searchParams: SearchParams }) {
  const [ctx, params] = await Promise.all([requirePageCtx(), searchParams]);
  const view = oneOf(params.view, ["reminders", "activity"], "reminders");
  const unread = await countUnread(ctx);
  return (
    <>
      <PageHeader title="Notifications">
        {view === "reminders" && unread > 0 && <ActionButton variant="outline" action={markNotificationsRead} input={{}} successMessage="All marked as read"><CheckCheck /> Mark all as read</ActionButton>}
      </PageHeader>
      <LinkTabs current={view} tabs={[{ value: "reminders", label: "Reminders", href: "/notifications", count: unread }, { value: "activity", label: "Household activity", href: "/notifications?view=activity" }]} />
      {view === "reminders" ? <Reminders notifications={await listNotifications(ctx)} /> : <Activity before={pick(params.before)} rows={await listActivity(ctx, { take: PAGE + 1, before: toDate(pick(params.before)) })} />}
    </>
  );
}

function toDate(value: string | undefined): Date | undefined {
  const date = value ? new Date(value) : undefined;
  return date && !Number.isNaN(date.getTime()) ? date : undefined;
}

function Reminders({ notifications }: { notifications: Awaited<ReturnType<typeof listNotifications>> }) {
  return (
    <Panel flush title="Recent" action={<PanelLink href="/settings#reminders">Reminder settings</PanelLink>}>
      {notifications.length ? <NotificationList notifications={notifications} /> : <EmptyState icon={Bell} title="No reminders yet">Bills, low stock, salary, warranties and maintenance dates will show up here when they need attention.</EmptyState>}
    </Panel>
  );
}

function Activity({ rows, before }: { rows: ActivityDTO[]; before?: string }) {
  const shown = rows.slice(0, PAGE);
  const days = new Map<string, ActivityDTO[]>();
  for (const row of shown) {
    const day = todayISO(new Date(row.at));
    days.set(day, [...(days.get(day) ?? []), row]);
  }
  if (!shown.length) return <Panel><EmptyState icon={History} title="No activity yet">Everything either of you adds or changes is recorded here.</EmptyState></Panel>;
  return (
    <>
      {[...days].map(([day, list]) => (
        <Panel key={day} title={formatDate(day)} flush>
          <ul className="divide-y">
            {list.map((a) => (
              <li key={a.id} className="flex flex-col gap-0.5 px-4 py-2.5 text-sm sm:flex-row sm:justify-between sm:gap-4 sm:px-5">
                <span>{a.summary}</span>
                <span className="shrink-0 text-[0.82rem] text-muted-foreground">{a.by}, {formatDateTime(a.at).split(", ").at(-1)}</span>
              </li>
            ))}
          </ul>
        </Panel>
      ))}
      <div className="flex justify-center gap-2">
        {before && <Button asChild variant="ghost"><Link href="/notifications?view=activity">Back to latest</Link></Button>}
        {rows.length > PAGE && <Button asChild variant="outline"><Link href={`/notifications?view=activity&before=${encodeURIComponent(shown.at(-1)!.at)}`}>Show older</Link></Button>}
      </div>
    </>
  );
}
