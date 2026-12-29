import type { Metadata } from "next";
import { Panel, PageHeader, Pill } from "@/components/app/primitives";
import { ActionButton } from "@/components/forms/action-button";
import { formatDate, todayISO } from "@/lib/dates";
import { setSetupHidden } from "@/server/actions/house";
import { requirePageCtx } from "@/server/context";
import { db } from "@/server/db";
import { env, features } from "@/server/env";
import { listCategories, listLocations } from "@/server/services/households";
import { CategoryList, HouseholdForm, InviteButton, LocationList, PasswordForm, ProfileForm, PushToggle } from "./settings-client";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const ctx = await requirePageCtx();
  const [{ setupHiddenAt, ...household }, members, expense, inventory, locations, credential] = await Promise.all([
    db.household.findUniqueOrThrow({ where: { id: ctx.householdId }, select: { name: true, address: true, billReminderDays: true, expiryAlertDays: true, warrantyAlertDays: true, setupHiddenAt: true } }),
    db.householdMember.findMany({ where: { householdId: ctx.householdId }, select: { id: true, displayName: true, role: true, active: true, joinedAt: true, user: { select: { email: true } } }, orderBy: { joinedAt: "asc" } }),
    listCategories(ctx.householdId, "EXPENSE", true),
    listCategories(ctx.householdId, "INVENTORY", true),
    listLocations(ctx.householdId),
    db.account.count({ where: { userId: ctx.user.id, providerId: "credential" } }),
  ]);
  const admin = ctx.role === "ADMIN";
  const me = members.find((m) => m.id === ctx.memberId)!;

  return (
    <>
      <PageHeader title="Settings" />
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Panel title="Your household" className="lg:col-span-2">
          {admin ? <HouseholdForm household={household} /> : <p className="text-sm text-muted-foreground">Only an admin can change these settings.</p>}
          {setupHiddenAt && (
            <div className="mt-4 flex flex-wrap items-center gap-3 border-t pt-4">
              <p className="min-w-0 flex-1 basis-60 text-sm text-muted-foreground">You closed the setup list on the dashboard.</p>
              <ActionButton size="sm" variant="outline" action={setSetupHidden} input={{ hidden: false }} successMessage="It is back on the dashboard">Show it again</ActionButton>
            </div>
          )}
        </Panel>

        <div id="members" className="min-w-0 scroll-mt-20">
          <Panel title="Members" description="Admins have the same rights as each other.">
            <ul className="mb-4 divide-y">
              {members.map((m) => (
                <li key={m.id} className="flex items-center gap-3 py-2.5 first:pt-0">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{m.displayName}{m.id === ctx.memberId && " (you)"}</span>
                    <span className="block truncate text-[0.82rem] text-muted-foreground">{m.user.email}, joined {formatDate(todayISO(m.joinedAt))}</span>
                  </span>
                  <Pill>{m.role === "ADMIN" ? "Admin" : "Member"}</Pill>
                </li>
              ))}
            </ul>
            {admin && <InviteButton household={household.name} />}
          </Panel>
        </div>

        <div id="reminders" className="min-w-0 scroll-mt-20">
          <Panel title="Reminders">
            {features.push ? (
              <PushToggle publicKey={env.VAPID_PUBLIC_KEY!} />
            ) : (
              <p className="text-sm text-muted-foreground">Reminders appear under Notifications. Push messages to your phone need VAPID keys on the server, which the README explains.</p>
            )}
          </Panel>
        </div>

        <Panel title="Your profile"><ProfileForm displayName={me.displayName} /></Panel>
        <Panel title="Password">{credential > 0 ? <PasswordForm /> : <p className="text-sm text-muted-foreground">You sign in with Google, so there is no HomeSync password to change.</p>}</Panel>

        <Panel title="Expense categories" description="Built-in ones can be renamed." flush>{admin && <CategoryList kind="EXPENSE" categories={expense} />}</Panel>
        <Panel title="Inventory categories" description="Built-in ones can be renamed." flush>{admin && <CategoryList kind="INVENTORY" categories={inventory} />}</Panel>
        <Panel title="Storage locations" className="lg:col-span-2"><LocationList locations={locations} /></Panel>
      </div>
    </>
  );
}
