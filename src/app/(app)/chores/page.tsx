import type { Metadata } from "next";
import { Check, ListChecks, Pencil, Plus, Trash2, Undo2 } from "lucide-react";
import { personHue } from "@/components/app/hues";
import { EmptyState, IconTile, Initial, PageHeader, Panel, Pill } from "@/components/app/primitives";
import { ActionButton } from "@/components/forms/action-button";
import type { Member } from "@/components/forms/inputs";
import { Button } from "@/components/ui/button";
import { CHORE_FREQUENCIES } from "@/lib/constants";
import { formatDate, relativeDay, todayISO } from "@/lib/dates";
import { completeChore, deleteChore, undoChore } from "@/server/actions/house";
import { requirePageCtx } from "@/server/context";
import { choreHistory, listChores, type ChoreDTO } from "@/server/services/chores";
import { ChoreDialog } from "./chore-dialog";

export const metadata: Metadata = { title: "Chores" };

export default async function ChoresPage() {
  const ctx = await requirePageCtx();
  const today = todayISO();
  const [chores, history] = await Promise.all([listChores(ctx, today), choreHistory(ctx, today)]);
  const due = chores.filter((c) => c.due);
  const later = chores.filter((c) => !c.due);
  const active = ctx.members.filter((m) => m.active);

  return (
    <>
      <PageHeader title="Chores" description="The jobs you do yourselves, with reminders and turns.">
        <ChoreDialog members={ctx.members} today={today} param="chore" trigger={<Button><Plus /> Add chore</Button>} />
      </PageHeader>

      {chores.length === 0 && history.recent.length === 0 ? (
        <Panel>
          <EmptyState icon={ListChecks} title="No chores yet">Add things like taking out the garbage or changing the water filter. HomeSync reminds you when each is due and keeps track of whose turn it is.</EmptyState>
        </Panel>
      ) : (
        <>
          <Panel title="To do now" flush>
            {due.length === 0 ? (
              <p className="flex items-center gap-2 px-4 py-4 text-sm text-muted-foreground sm:px-5"><Check className="size-4 text-ink-green" aria-hidden /> Nothing is due today.</p>
            ) : (
              <ul className="divide-y">{due.map((c) => <ChoreRow key={c.id} chore={c} members={ctx.members} today={today} />)}</ul>
            )}
          </Panel>
          {later.length > 0 && (
            <Panel title="Coming up" flush>
              <ul className="divide-y">{later.map((c) => <ChoreRow key={c.id} chore={c} members={ctx.members} today={today} />)}</ul>
            </Panel>
          )}
        </>
      )}

      {history.recent.length > 0 && (
        <Panel title="Done lately" description={active.length > 1 ? `Last 30 days: ${active.map((m) => `${m.name} ${history.counts.get(m.id) ?? 0}`).join(", ")}` : undefined} flush>
          <ul className="divide-y">
            {history.recent.map((h) => (
              <li key={h.id} className="flex items-center gap-3 py-2 pr-2 pl-4 sm:pl-5">
                <Initial name={h.by} hue={personHue(ctx.members, h.byId)} className="size-8 text-[0.8rem]" />
                <p className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{h.title}</span>
                  <span className="block truncate text-[0.82rem] text-muted-foreground">{h.by}, {formatDate(h.date)}</span>
                </p>
                {h.canUndo && <ActionButton size="sm" variant="ghost" action={undoChore} input={{ id: h.choreId }} successMessage="Back on the list"><Undo2 /> Undo</ActionButton>}
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}

function ChoreRow({ chore: c, members, today }: { chore: ChoreDTO; members: Member[]; today: string }) {
  const late = c.nextDue < today;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-5">
      {c.assignedTo ? <Initial name={c.assignedTo.name} hue={personHue(members, c.assignedTo.id)} /> : <IconTile icon={ListChecks} hue="green" />}
      <div className="min-w-0 flex-1 basis-40">
        <p className="truncate font-medium">{c.title}</p>
        <p className="text-[0.82rem] text-muted-foreground">
          {[c.assignedTo ? (c.takeTurns ? `${c.assignedTo.name}’s turn` : c.assignedTo.name) : "Whoever is free", CHORE_FREQUENCIES[c.frequency].toLowerCase(), !c.due && `due ${formatDate(c.nextDue)}, ${relativeDay(c.nextDue, today)}`].filter(Boolean).join(" · ")}
        </p>
        {(c.notes || c.last) && <p className="truncate text-[0.8rem] text-muted-foreground">{[c.notes, c.last && `Last done ${formatDate(c.last.date)} by ${c.last.by}`].filter(Boolean).join(" · ")}</p>}
      </div>
      {late && <Pill tone="warn">Since {formatDate(c.nextDue)}</Pill>}
      <div className="ml-auto flex items-center gap-1">
        <ActionButton size="icon-sm" variant="ghost" aria-label={`Remove ${c.title}`} action={deleteChore} input={{ id: c.id }} successMessage="Chore removed" confirm={{ title: `Remove “${c.title}”?`, body: "It stops coming up, and its past ticks are removed too.", label: "Remove chore" }}><Trash2 /></ActionButton>
        <ChoreDialog chore={c} members={members} today={today} trigger={<Button size="icon-sm" variant="ghost" aria-label={`Edit ${c.title}`}><Pencil /></Button>} />
        <ActionButton size="sm" variant={c.due ? "default" : "outline"} action={completeChore} input={{ id: c.id, due: c.nextDue }} successMessage="Done. Nice work." aria-label={`Mark ${c.title} as done`}><Check /> Done</ActionButton>
      </div>
    </li>
  );
}
