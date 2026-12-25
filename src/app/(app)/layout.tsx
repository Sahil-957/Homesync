import { Shell } from "@/components/app/shell";
import { requirePageCtx } from "@/server/context";
import { countUnread, ensureAutomation } from "@/server/services/notifications";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requirePageCtx();
  await ensureAutomation(ctx.householdId);
  const me = ctx.members.find((m) => m.id === ctx.memberId);
  return (
    <Shell user={{ name: me?.name ?? ctx.user.name, email: ctx.user.email }} household={ctx.household} households={ctx.households} unread={await countUnread(ctx)}>
      {children}
    </Shell>
  );
}
