import type { Metadata } from "next";
import { Pencil, Plus, Refrigerator, Wrench } from "lucide-react";
import { SearchFilter, SelectFilter } from "@/components/app/filters";
import { taskStyle } from "@/components/app/category-style";
import { EmptyState, LinkTabs, PageHeader, Panel, Pill, IconTile } from "@/components/app/primitives";
import { ActionButton } from "@/components/forms/action-button";
import { labelOptions } from "@/components/forms/options";
import { Button } from "@/components/ui/button";
import { MAINTENANCE_CATEGORIES, TASK_PRIORITIES, TASK_STATUSES } from "@/lib/constants";
import { addDays, formatDate, todayISO } from "@/lib/dates";
import { formatPaise } from "@/lib/money";
import { oneOf, pick, type SearchParams } from "@/lib/search-params";
import { setAssetActive } from "@/server/actions/home";
import { requirePageCtx } from "@/server/context";
import { listAssets, listTasks, type AssetDTO, type TaskDTO } from "@/server/services/maintenance";
import { AddTaskButton, AssetDialog, Attachments, PRIORITY_TONE, TaskDetails, TaskDialog, type TaskOptions } from "./maintenance-dialogs";

export const metadata: Metadata = { title: "Maintenance" };

const RANK = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

export default async function MaintenancePage({ searchParams }: { searchParams: SearchParams }) {
  const [ctx, params] = await Promise.all([requirePageCtx(), searchParams]);
  const view = oneOf(params.view, ["tasks", "appliances"], "tasks");
  const today = todayISO();
  const [tasks, assets] = await Promise.all([listTasks(ctx), listAssets(ctx)]);
  const options: TaskOptions = { members: ctx.members, me: ctx.memberId, today, assets: assets.filter((a) => a.active).map(({ id, name }) => ({ id, name })) };
  const isOpen = (t: TaskDTO) => t.status === "PENDING" || t.status === "IN_PROGRESS";

  return (
    <>
      <PageHeader title="Maintenance" description="Repairs, regular jobs and the appliances in your home.">
        {view === "appliances" ? (
          <AssetDialog trigger={<Button><Plus /> Add appliance</Button>} />
        ) : (
          <TaskDialog options={options} param="task" trigger={<Button><Plus /> Add task</Button>} />
        )}
      </PageHeader>
      <LinkTabs
        current={view}
        tabs={[
          { value: "tasks", label: "Tasks", href: "/maintenance", count: tasks.filter(isOpen).length },
          { value: "appliances", label: "Appliances", href: "/maintenance?view=appliances" },
        ]}
      />
      {view === "appliances" ? <Appliances assets={assets} options={options} today={today} /> : <Tasks tasks={tasks} options={options} isOpen={isOpen} q={pick(params.q)?.toLowerCase()} status={pick(params.status)} category={pick(params.category)} />}
    </>
  );
}

function Tasks({ tasks, options, isOpen, q, status, category }: { tasks: TaskDTO[]; options: TaskOptions; isOpen: (t: TaskDTO) => boolean; q?: string; status?: string; category?: string }) {
  const shown = tasks.filter((t) => (!q || `${t.title} ${t.vendor ?? ""} ${t.asset?.name ?? ""}`.toLowerCase().includes(q)) && (!status || t.status === status) && (!category || t.category === category));
  const open = shown.filter(isOpen).sort((a, b) => RANK[a.priority] - RANK[b.priority] || (a.expectedDate ?? "9999").localeCompare(b.expectedDate ?? "9999"));
  const closed = shown.filter((t) => !isOpen(t)).sort((a, b) => (b.completedDate ?? b.createdDate).localeCompare(a.completedDate ?? a.createdDate));
  if (tasks.length === 0) {
    return <Panel><EmptyState icon={Wrench} title="Nothing to fix">Add a task when something breaks or a service is due. Costs you record are split and added to expenses.</EmptyState></Panel>;
  }
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <SearchFilter placeholder="Search tasks" />
        <SelectFilter param="status" label="Any status" options={labelOptions(TASK_STATUSES)} />
        <SelectFilter param="category" label="All categories" options={labelOptions(MAINTENANCE_CATEGORIES)} />
      </div>
      {shown.length === 0 && <Panel><EmptyState icon={Wrench} title="No tasks match" /></Panel>}
      {open.length > 0 && <Panel title="To do" flush><TaskList tasks={open} options={options} /></Panel>}
      {closed.length > 0 && <Panel title="Done and cancelled" flush><TaskList tasks={closed} options={options} /></Panel>}
    </>
  );
}

function TaskList({ tasks, options }: { tasks: TaskDTO[]; options: TaskOptions }) {
  return (
    <ul className="divide-y">
      {tasks.map((t) => {
        const open = t.status === "PENDING" || t.status === "IN_PROGRESS";
        return (
          <li key={t.id}>
            <TaskDetails
              task={t}
              options={options}
              trigger={
                <button type="button" className="flex w-full items-center gap-3 px-4 py-3 text-left outline-none hover:bg-muted/60 focus-visible:bg-muted sm:px-5">
                  <IconTile {...taskStyle(t.category)} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{t.title}</span>
                    <span className="block truncate text-[0.82rem] text-muted-foreground">
                      {[MAINTENANCE_CATEGORIES[t.category], t.assignedTo?.name, t.completedDate ? `done ${formatDate(t.completedDate)}` : t.expectedDate && `by ${formatDate(t.expectedDate)}`, t.vendor].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className="flex flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-2">
                    {t.actualCost > 0 && <span className="font-medium tabular-nums">{formatPaise(t.actualCost)}</span>}
                    {t.overdue ? <Pill tone="bad">Overdue</Pill> : open && (t.priority === "HIGH" || t.priority === "URGENT") && <Pill tone={PRIORITY_TONE[t.priority]}>{TASK_PRIORITIES[t.priority]}</Pill>}
                    {t.status !== "PENDING" && <Pill tone={t.status === "COMPLETED" ? "good" : "neutral"}>{TASK_STATUSES[t.status]}</Pill>}
                  </span>
                </button>
              }
            />
          </li>
        );
      })}
    </ul>
  );
}

function Appliances({ assets, options, today }: { assets: AssetDTO[]; options: TaskOptions; today: string }) {
  if (assets.length === 0) {
    return <Panel><EmptyState icon={Refrigerator} title="No appliances yet">Keep the warranty, invoice and service history of each appliance in one place.</EmptyState></Panel>;
  }
  const active = assets.filter((a) => a.active);
  const retired = assets.filter((a) => !a.active);
  return (
    <>
      <div className="grid items-start gap-5 lg:grid-cols-2">{active.map((a) => <ApplianceCard key={a.id} asset={a} options={options} today={today} />)}</div>
      {retired.length > 0 && (
        <Panel title="Retired" flush>
          <ul className="divide-y">
            {retired.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 px-4 py-2.5 sm:px-5">
                <span>{a.name}</span>
                <ActionButton size="sm" variant="ghost" action={setAssetActive} input={{ id: a.id, active: true }} successMessage="Appliance restored">Restore</ActionButton>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}

function ApplianceCard({ asset: a, options, today }: { asset: AssetDTO; options: TaskOptions; today: string }) {
  const warranty = !a.warrantyExpiry ? null : a.warrantyExpiry < today ? <Pill>Warranty ended</Pill> : <Pill tone={a.warrantyExpiry <= addDays(today, 30) ? "warn" : "good"}>Warranty until {formatDate(a.warrantyExpiry)}</Pill>;
  const facts = [
    a.purchaseDate && ["Bought", formatDate(a.purchaseDate)],
    a.purchasePrice !== null && ["Price", formatPaise(a.purchasePrice)],
    a.serialNumber && ["Serial number", a.serialNumber],
    a.warrantyExpiry && a.warrantyExpiry < today && ["Warranty ended", formatDate(a.warrantyExpiry)],
  ].filter((f): f is [string, string] => Array.isArray(f));
  const spent = a.services.reduce((sum, s) => sum + s.cost, 0);
  return (
    <Panel title={a.name} description={[a.brand, a.model].filter(Boolean).join(" ") || undefined} action={warranty}>
      <div className="space-y-4 text-sm">
        {facts.length > 0 && <dl className="grid grid-cols-2 gap-3">{facts.map(([k, v]) => <div key={k}><dt className="text-[0.78rem] text-muted-foreground">{k}</dt><dd className="font-medium break-words">{v}</dd></div>)}</dl>}
        {a.notes && <p>{a.notes}</p>}
        {a.documents.length > 0 && <Attachments documents={a.documents} />}
        <div>
          <h3 className="font-semibold">Service history{spent > 0 && <span className="font-normal text-muted-foreground">, {formatPaise(spent)} in total</span>}</h3>
          {a.services.length === 0 ? <p className="mt-1 text-muted-foreground">No services recorded.</p> : (
            <ul className="mt-1 divide-y">
              {a.services.map((s) => (
                <li key={s.id} className="flex justify-between gap-3 py-2">
                  <span className="min-w-0"><span className="block truncate">{s.title}</span><span className="block text-[0.8rem] text-muted-foreground">{[formatDate(s.date), TASK_STATUSES[s.status], s.vendor].filter(Boolean).join(" · ")}</span></span>
                  {s.cost > 0 && <span className="tabular-nums">{formatPaise(s.cost)}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <AddTaskButton assetId={a.id} options={options} />
          <AssetDialog asset={a} trigger={<Button variant="outline" size="sm"><Pencil /> Edit</Button>} />
          <ActionButton size="sm" variant="ghost" action={setAssetActive} input={{ id: a.id, active: false }} successMessage="Appliance retired" confirm={{ title: `Retire ${a.name}?`, body: "Warranty reminders stop. Its details and history are kept, and you can restore it.", label: "Retire" }}>Retire</ActionButton>
        </div>
      </div>
    </Panel>
  );
}
