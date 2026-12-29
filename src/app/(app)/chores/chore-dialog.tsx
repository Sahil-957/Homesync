"use client";

import { useState, type ReactNode } from "react";
import { ActionForm, Field, FieldRow } from "@/components/forms/action-form";
import { FormDialog } from "@/components/forms/form-dialog";
import { OptionSelect, type Member } from "@/components/forms/inputs";
import { labelOptions } from "@/components/forms/options";
import { Suggestions } from "@/components/forms/suggestions";
import { Input } from "@/components/ui/input";
import { CHORE_FREQUENCIES } from "@/lib/constants";
import { saveChore } from "@/server/actions/house";
import type { ChoreDTO } from "@/server/services/chores";

type Frequency = keyof typeof CHORE_FREQUENCIES;
const IDEAS: Record<string, Frequency> = {
  "Take out the garbage": "DAILY",
  "Water the plants": "DAILY",
  "Buy vegetables": "WEEKLY",
  "Clean the bathroom": "WEEKLY",
  "Clean the fridge": "MONTHLY",
  "Book a gas cylinder": "BIMONTHLY",
  "Change the water filter": "HALF_YEARLY",
  "Service the AC": "HALF_YEARLY",
};

type Props = { chore?: ChoreDTO; members: Member[]; today: string };

export function ChoreDialog({ trigger, param, ...props }: Props & { trigger: ReactNode; param?: string }) {
  return (
    <FormDialog title={props.chore ? "Edit chore" : "Add a chore"} description={props.chore ? undefined : "Jobs you two do yourselves. The maid’s jobs are on the Maid page."} trigger={trigger} param={param}>
      {(close) => <ChoreForm {...props} close={close} />}
    </FormDialog>
  );
}

function ChoreForm({ chore, members, today, close }: Props & { close: () => void }) {
  const active = members.filter((m) => m.active);
  const [title, setTitle] = useState(chore?.title ?? "");
  const [frequency, setFrequency] = useState<string>(chore?.frequency ?? "WEEKLY");
  const [who, setWho] = useState(chore?.takeTurns ? "TURNS" : (chore?.assignedTo?.id ?? ""));
  const [first, setFirst] = useState(chore?.assignedTo?.id ?? active[0]?.id ?? "");
  const people = active.map((m) => ({ value: m.id, label: m.name }));
  const assigned = who === "TURNS" ? first : who;
  return (
    <ActionForm action={saveChore} submitLabel={chore ? "Save changes" : "Add chore"} successMessage={chore ? "Chore updated" : "Chore added"} onSuccess={close} onCancel={close}>
      {chore && <input type="hidden" name="id" value={chore.id} />}
      <input type="hidden" name="assignedToId" value={assigned} />
      {who === "TURNS" && <input type="hidden" name="takeTurns" value="true" />}
      <Field name="title" label="What needs doing?">
        <Input name="title" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus={!chore} />
      </Field>
      {!chore && !title && (
        <Suggestions
          label="Common chores"
          items={Object.keys(IDEAS)}
          onPick={(idea) => {
            setTitle(idea);
            setFrequency(IDEAS[idea]);
          }}
        />
      )}
      <FieldRow>
        <Field name="frequency" label="How often">
          <OptionSelect name="frequency" value={frequency} onChange={(e) => setFrequency(e.target.value)} options={labelOptions(CHORE_FREQUENCIES)} />
        </Field>
        <Field name="nextDue" label={chore ? "Next due" : "First due"}>
          <Input name="nextDue" type="date" defaultValue={chore?.nextDue ?? today} />
        </Field>
      </FieldRow>
      <FieldRow>
        <Field name="who" label="Who does it">
          <OptionSelect value={who} onChange={(e) => setWho(e.target.value)} empty="Whoever is free" options={[...(active.length > 1 ? [{ value: "TURNS", label: "Take turns" }] : []), ...people]} />
        </Field>
        {who === "TURNS" && (
          <Field name="first" label={chore ? "Whose turn is next" : "Who goes first"}>
            <OptionSelect value={first} onChange={(e) => setFirst(e.target.value)} options={people} />
          </Field>
        )}
      </FieldRow>
      <Field name="notes" label="Notes" optional>
        <Input name="notes" defaultValue={chore?.notes ?? ""} />
      </Field>
    </ActionForm>
  );
}
