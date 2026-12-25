"use client";

import { useState, type ReactNode } from "react";
import { CheckCircle2, IndianRupee, Paperclip, Pencil, Phone, Play, Plus, RotateCcw, Trash2 } from "lucide-react";
import { Pill } from "@/components/app/primitives";
import { ActionButton } from "@/components/forms/action-button";
import { ActionForm, Field, FieldRow } from "@/components/forms/action-form";
import { FormDialog } from "@/components/forms/form-dialog";
import { FileInput, MemberSelect, MoneyInput, OptionSelect, PaymentSelect, type Member } from "@/components/forms/inputs";
import { labelOptions, namedOptions } from "@/components/forms/options";
import { amountInPaise, SplitEditor } from "@/components/forms/split-editor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { MAINTENANCE_CATEGORIES, TASK_PRIORITIES, TASK_STATUSES } from "@/lib/constants";
import { formatDate } from "@/lib/dates";
import { formatPaise, paiseToInput } from "@/lib/money";
import { addTaskCost, saveAsset, saveTask, setTaskStatus, voidTaskCost } from "@/server/actions/home";
import type { AssetDTO, TaskDTO } from "@/server/services/maintenance";

export type TaskOptions = { members: Member[]; me: string; today: string; assets: { id: string; name: string }[] };

export function TaskDialog({ task, assetId, options, trigger, param }: { task?: TaskDTO; assetId?: string; options: TaskOptions; trigger?: ReactNode; param?: string }) {
  return (
    <FormDialog title={task ? "Edit task" : "Add maintenance task"} trigger={trigger} param={param}>
      {(close) => (
        <ActionForm action={saveTask} submitLabel={task ? "Save changes" : "Add task"} successMessage={task ? "Task updated" : "Task added"} onSuccess={close} onCancel={close}>
          {task && <input type="hidden" name="id" value={task.id} />}
          <Field name="title" label="What needs doing?">
            <Input name="title" defaultValue={task?.title} placeholder="Kitchen tap is leaking" autoFocus={!task} />
          </Field>
          <FieldRow>
            <Field name="category" label="Category">
              <OptionSelect name="category" defaultValue={task?.category ?? (assetId ? "APPLIANCE" : "PLUMBING")} options={labelOptions(MAINTENANCE_CATEGORIES)} />
            </Field>
            <Field name="priority" label="Priority">
              <OptionSelect name="priority" defaultValue={task?.priority ?? "MEDIUM"} options={labelOptions(TASK_PRIORITIES)} />
            </Field>
          </FieldRow>
          <FieldRow>
            <Field name="expectedDate" label="Get it done by" optional>
              <Input name="expectedDate" type="date" defaultValue={task?.expectedDate ?? ""} />
            </Field>
            <Field name="assignedToId" label="Assigned to" optional>
              <MemberSelect name="assignedToId" empty="Nobody yet" members={options.members} defaultValue={task?.assignedTo?.id ?? ""} />
            </Field>
          </FieldRow>
          <FieldRow>
            <Field name="vendor" label="Vendor or technician" optional>
              <Input name="vendor" defaultValue={task?.vendor ?? ""} />
            </Field>
            <Field name="vendorContact" label="Their phone" optional>
              <Input name="vendorContact" type="tel" defaultValue={task?.vendorContact ?? ""} />
            </Field>
          </FieldRow>
          <FieldRow>
            <Field name="estimatedCost" label="Estimated cost" optional>
              <MoneyInput name="estimatedCost" defaultValue={paiseToInput(task?.estimatedCost)} />
            </Field>
            <Field name="status" label="Status">
              <OptionSelect name="status" defaultValue={task?.status ?? "PENDING"} options={labelOptions(TASK_STATUSES)} />
            </Field>
          </FieldRow>
          {options.assets.length > 0 && (
            <Field name="assetId" label="Appliance" optional>
              <OptionSelect name="assetId" defaultValue={task?.asset?.id ?? assetId ?? ""} empty="Not about an appliance" options={namedOptions(options.assets)} />
            </Field>
          )}
          <Field name="description" label="Details" optional>
            <Textarea name="description" rows={3} defaultValue={task?.description ?? ""} />
          </Field>
          <Field name="file" label="Photo or quote" optional>
            <FileInput />
          </Field>
        </ActionForm>
      )}
    </FormDialog>
  );
}

export const PRIORITY_TONE = { LOW: "neutral", MEDIUM: "neutral", HIGH: "warn", URGENT: "bad" } as const;

export function TaskDetails({ task, options, trigger }: { task: TaskDTO; options: TaskOptions; trigger: ReactNode }) {
  const done = task.status === "COMPLETED" || task.status === "CANCELLED";
  const facts: [string, ReactNode][] = [
    ["Category", MAINTENANCE_CATEGORIES[task.category]],
    ["Added", `${formatDate(task.createdDate)} by ${task.createdBy}`],
    ["Expected by", task.expectedDate && formatDate(task.expectedDate)],
    ["Completed", task.completedDate && formatDate(task.completedDate)],
    ["Assigned to", task.assignedTo?.name],
    ["Appliance", task.asset?.name],
    ["Vendor", task.vendor],
    ["Phone", task.vendorContact && <a key="phone" href={`tel:${task.vendorContact}`} className="inline-flex items-center gap-1 text-primary hover:underline"><Phone className="size-3.5" aria-hidden /> {task.vendorContact}</a>],
    ["Estimated cost", task.estimatedCost !== null && formatPaise(task.estimatedCost)],
    ["Actual cost", task.costs.length > 0 && formatPaise(task.actualCost)],
  ];
  return (
    <FormDialog title={task.title} trigger={trigger} param={task.id}>
      {(close) => (
        <>
          <div className="space-y-4 overflow-y-auto px-5 py-4 text-sm">
            <div className="flex flex-wrap gap-1.5">
              <Pill tone={task.status === "COMPLETED" ? "good" : "neutral"}>{TASK_STATUSES[task.status]}</Pill>
              <Pill tone={done ? "neutral" : PRIORITY_TONE[task.priority]}>{TASK_PRIORITIES[task.priority]} priority</Pill>
              {task.overdue && <Pill tone="bad">Overdue</Pill>}
            </div>
            {task.description && <p className="whitespace-pre-wrap">{task.description}</p>}
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
              {facts.filter(([, value]) => value).map(([label, value]) => (
                <div key={label}><dt className="text-[0.78rem] text-muted-foreground">{label}</dt><dd className="font-medium">{value}</dd></div>
              ))}
            </dl>
            {task.costs.length > 0 && (
              <div>
                <h3 className="mb-1 font-semibold">Costs</h3>
                <ul className="divide-y rounded-lg border">
                  {task.costs.map((c) => (
                    <li key={c.id} className="flex items-center gap-2 py-1.5 pr-1 pl-3">
                      <span className="min-w-0 flex-1"><span className="font-medium tabular-nums">{formatPaise(c.amount)}</span> <span className="text-muted-foreground">{formatDate(c.date)}, {c.by}{c.notes && `. ${c.notes}`}</span></span>
                      <ActionButton variant="ghost" size="icon-sm" aria-label="Remove cost" action={voidTaskCost} input={{ id: c.id }} successMessage="Cost removed" confirm={{ title: "Remove this cost?", body: "Its expense also stops counting. Both stay in the activity history.", label: "Remove cost" }}><Trash2 /></ActionButton>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {task.documents.length > 0 && <Attachments documents={task.documents} />}
          </div>
          <div className="flex flex-wrap justify-end gap-2 border-t px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <TaskDialog task={task} options={options} trigger={<Button variant="ghost" className="mr-auto"><Pencil /> Edit</Button>} />
            <CostDialog task={task} options={options} />
            {task.status === "PENDING" && <ActionButton variant="outline" action={setTaskStatus} input={{ id: task.id, status: "IN_PROGRESS" as const }} successMessage="Task started"><Play /> Start</ActionButton>}
            {done ? (
              <ActionButton variant="outline" action={setTaskStatus} input={{ id: task.id, status: "PENDING" as const }} successMessage="Task reopened" onSuccess={close}><RotateCcw /> Reopen</ActionButton>
            ) : (
              <ActionButton action={setTaskStatus} input={{ id: task.id, status: "COMPLETED" as const }} successMessage="Task completed" onSuccess={close}><CheckCircle2 /> Complete</ActionButton>
            )}
          </div>
        </>
      )}
    </FormDialog>
  );
}

export function Attachments({ documents }: { documents: { id: string; name: string; versionId: string }[] }) {
  return (
    <ul className="space-y-1.5 text-sm">
      {documents.map((d) => (
        <li key={d.id}>
          <a href={`/api/files/${d.versionId}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-primary hover:underline">
            <Paperclip className="size-3.5" aria-hidden /> {d.name}
          </a>
        </li>
      ))}
    </ul>
  );
}

function CostDialog({ task, options }: { task: TaskDTO; options: TaskOptions }) {
  return (
    <FormDialog title="Add a cost" description={`${task.title}. It is added to your expenses under Maintenance.`} trigger={<Button variant="outline"><IndianRupee /> Add cost</Button>}>
      {(close) => <CostForm task={task} options={options} close={close} />}
    </FormDialog>
  );
}

function CostForm({ task, options, close }: { task: TaskDTO; options: TaskOptions; close: () => void }) {
  const [amount, setAmount] = useState(task.costs.length === 0 && task.estimatedCost ? paiseToInput(task.estimatedCost) : "");
  return (
    <ActionForm action={addTaskCost} submitLabel="Add cost" successMessage="Cost and expense added" onSuccess={close} onCancel={close}>
      <input type="hidden" name="taskId" value={task.id} />
      <FieldRow>
        <Field name="amount" label="Amount paid"><MoneyInput name="amount" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field name="date" label="Paid on"><Input name="date" type="date" defaultValue={options.today} /></Field>
      </FieldRow>
      <FieldRow>
        <Field name="paidById" label="Paid by"><MemberSelect name="paidById" members={options.members} defaultValue={options.me} /></Field>
        <Field name="paymentMethod" label="Payment method"><PaymentSelect name="paymentMethod" /></Field>
      </FieldRow>
      <SplitEditor members={options.members} me={options.me} total={amountInPaise(amount)} />
      <Field name="notes" label="Notes" optional><Input name="notes" /></Field>
      <Field name="file" label="Receipt" optional><FileInput label="Attach the receipt" /></Field>
    </ActionForm>
  );
}

export function AssetDialog({ asset, trigger }: { asset?: AssetDTO; trigger: ReactNode }) {
  return (
    <FormDialog title={asset ? "Edit appliance" : "Add appliance"} trigger={trigger}>
      {(close) => (
        <ActionForm action={saveAsset} submitLabel={asset ? "Save changes" : "Add appliance"} successMessage={asset ? "Appliance updated" : "Appliance added"} onSuccess={close} onCancel={close}>
          {asset && <input type="hidden" name="id" value={asset.id} />}
          <Field name="name" label="Name"><Input name="name" defaultValue={asset?.name} placeholder="Washing machine" autoFocus={!asset} /></Field>
          <FieldRow>
            <Field name="brand" label="Brand" optional><Input name="brand" defaultValue={asset?.brand ?? ""} /></Field>
            <Field name="model" label="Model" optional><Input name="model" defaultValue={asset?.model ?? ""} /></Field>
          </FieldRow>
          <FieldRow>
            <Field name="serialNumber" label="Serial number" optional><Input name="serialNumber" defaultValue={asset?.serialNumber ?? ""} /></Field>
            <Field name="purchasePrice" label="Price" optional hint="For your records. It is not added to expenses."><MoneyInput name="purchasePrice" defaultValue={paiseToInput(asset?.purchasePrice)} /></Field>
          </FieldRow>
          <FieldRow>
            <Field name="purchaseDate" label="Bought on" optional><Input name="purchaseDate" type="date" defaultValue={asset?.purchaseDate ?? ""} /></Field>
            <Field name="warrantyExpiry" label="Warranty ends" optional><Input name="warrantyExpiry" type="date" defaultValue={asset?.warrantyExpiry ?? ""} /></Field>
          </FieldRow>
          <Field name="notes" label="Notes" optional><Input name="notes" defaultValue={asset?.notes ?? ""} /></Field>
          <Field name="file" label="Warranty card or invoice" optional><FileInput /></Field>
        </ActionForm>
      )}
    </FormDialog>
  );
}

export const AddTaskButton = ({ options, assetId }: { options: TaskOptions; assetId: string }) => (
  <TaskDialog assetId={assetId} options={options} trigger={<Button variant="outline" size="sm"><Plus /> Service task</Button>} />
);
