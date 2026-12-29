"use client";

import { useState, type ReactNode } from "react";
import { cn } from "cn";
import { ActionForm, Field, useFieldError } from "@/components/forms/action-form";
import { FormDialog } from "@/components/forms/form-dialog";
import { Suggestions } from "@/components/forms/suggestions";
import { WeekdayPicker } from "@/components/forms/weekday-picker";
import { Input } from "@/components/ui/input";
import { VISIT_KEYS, type Visit } from "@/lib/attendance";
import { VISITS } from "@/lib/constants";
import { COMMON_JOBS } from "@/lib/dishes";
import { saveDuty } from "@/server/actions/home";
import type { DutyDTO } from "@/server/services/staff";

const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];
type Props = { staffId: string; visitsPerDay: number; duty?: DutyDTO; taken: string[] };

export function DutyDialog({ trigger, ...props }: Props & { trigger: ReactNode }) {
  return (
    <FormDialog title={props.duty ? "Edit job" : "Add a job"} description={props.duty ? undefined : "Something to do regularly, besides cooking."} trigger={trigger}>
      {(close) => <DutyForm {...props} close={close} />}
    </FormDialog>
  );
}

function DutyForm({ staffId, visitsPerDay, duty, taken, close }: Props & { close: () => void }) {
  const [title, setTitle] = useState(duty?.title ?? "");
  const [visits, setVisits] = useState<Visit[]>(duty?.visits ?? ["MORNING"]);
  const [days, setDays] = useState(duty?.weekdays.length ? duty.weekdays : EVERY_DAY);
  return (
    <ActionForm action={saveDuty} submitLabel={duty ? "Save changes" : "Add job"} successMessage="Job saved" onSuccess={close} onCancel={close}>
      {duty && <input type="hidden" name="id" value={duty.id} />}
      <input type="hidden" name="staffId" value={staffId} />
      <input type="hidden" name="visits" value={JSON.stringify(visits)} />
      <input type="hidden" name="weekdays" value={JSON.stringify(days)} />
      <Field name="title" label="Job">
        <Input name="title" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus={!duty} />
      </Field>
      {!title && <Suggestions label="Common jobs" items={COMMON_JOBS.filter((j) => !taken.includes(j))} onPick={setTitle} />}
      {visitsPerDay > 1 && (
        <fieldset>
          <legend className="mb-1.5 text-[0.82rem] font-medium">On which visits</legend>
          <div className="grid grid-cols-2 gap-2">
            {VISIT_KEYS.map((visit) => {
              const on = visits.includes(visit);
              return (
                <button key={visit} type="button" aria-pressed={on} onClick={() => setVisits(on ? visits.filter((v) => v !== visit) : [...visits, visit])} className={cn("h-11 rounded-lg border font-medium text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50", on && "border-primary bg-accent text-accent-foreground")}>
                  {VISITS[visit]}
                </button>
              );
            })}
          </div>
          <VisitsError />
        </fieldset>
      )}
      <WeekdayPicker label="On these days" value={days} onChange={setDays} />
    </ActionForm>
  );
}

function VisitsError() {
  const error = useFieldError("visits");
  return error ? <p className="mt-1.5 text-[0.78rem] text-destructive">{error}</p> : null;
}
