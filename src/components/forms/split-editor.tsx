"use client";

import { useState } from "react";
import { cn } from "cn";
import { useFieldError } from "@/components/forms/action-form";
import { MemberSelect, type Member } from "@/components/forms/inputs";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { allocate, formatPaise, paiseToInput, toPaise } from "@/lib/money";

type Mode = "EQUAL" | "PERCENTAGE" | "CUSTOM" | "INDIVIDUAL";
const MODES: { value: Mode; label: string }[] = [
  { value: "EQUAL", label: "Equally" },
  { value: "PERCENTAGE", label: "By %" },
  { value: "CUSTOM", label: "By amount" },
  { value: "INDIVIDUAL", label: "Personal" },
];

export type SplitDefaults = {
  scope: "SHARED" | "INDIVIDUAL";
  splitType: "EQUAL" | "PERCENTAGE" | "CUSTOM";
  splits: { memberId: string; amount: number; percentage: string | null }[];
};

const parse = (text: string) => {
  const cleaned = text.replace(/[₹%,\s]/g, "");
  return /^\d{1,9}(\.\d{1,2})?$/.test(cleaned) ? toPaise(cleaned) : 0;
};

/** Read an amount the user is still typing. */
export const amountInPaise = parse;

/** Chooses who shares a cost. Submits one JSON field named "split". */
export function SplitEditor({ members, me, total, defaults }: { members: Member[]; me: string; total: number; defaults?: SplitDefaults }) {
  const people = members.filter((m) => m.active || defaults?.splits.some((s) => s.memberId === m.id));
  const [mode, setMode] = useState<Mode>(defaults ? (defaults.scope === "INDIVIDUAL" ? "INDIVIDUAL" : defaults.splitType) : "EQUAL");
  const [owner, setOwner] = useState(defaults?.scope === "INDIVIDUAL" ? defaults.splits[0].memberId : me);
  const [included, setIncluded] = useState<string[]>(
    defaults?.scope === "SHARED" && defaults.splitType === "EQUAL" ? defaults.splits.map((s) => s.memberId) : people.map((p) => p.id),
  );
  const [percent, setPercent] = useState<Record<string, string>>(() => {
    const even = allocate(10_000, people.map(() => 1));
    return Object.fromEntries(people.map((p, i) => [p.id, defaults?.splits.find((s) => s.memberId === p.id)?.percentage ?? paiseToInput(even[i])]));
  });
  const [custom, setCustom] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      people.map((p) => {
        const split = defaults?.splitType === "CUSTOM" ? defaults.splits.find((s) => s.memberId === p.id) : undefined;
        return [p.id, split ? paiseToInput(split.amount) : ""];
      }),
    ),
  );
  const error = useFieldError("split");

  const shares = people
    .filter((p) => mode !== "EQUAL" || included.includes(p.id))
    .map((p) => ({ memberId: p.id, value: (mode === "PERCENTAGE" ? percent[p.id] : mode === "CUSTOM" ? custom[p.id] : "") ?? "" }));
  const value = JSON.stringify(mode === "INDIVIDUAL" ? { scope: "INDIVIDUAL", ownerId: owner } : { scope: "SHARED", type: mode, shares });

  // Typing one share fills in the other when exactly two people split a cost.
  function edit(id: string, text: string, whole: number, set: typeof setPercent) {
    const other = people.length === 2 ? people.find((p) => p.id !== id) : undefined;
    set((current) => ({
      ...current,
      [id]: text,
      ...(other && whole > 0 && parse(text) <= whole && { [other.id]: paiseToInput(whole - parse(text)) }),
    }));
  }

  const equalShares = included.length && total > 0 ? allocate(total, included.map(() => 1)) : [];
  const sum = shares.reduce((acc, s) => acc + parse(s.value), 0);
  const target = mode === "PERCENTAGE" ? 10_000 : total;
  const left = target - sum;

  return (
    <fieldset className="space-y-2.5">
      <legend className="mb-1.5 text-[0.82rem] font-medium">Split</legend>
      <input type="hidden" name="split" value={value} />
      <div className="grid grid-cols-4 gap-1 rounded-lg bg-secondary p-1" role="radiogroup" aria-label="How to split">
        {MODES.map((m) => (
          <button
            key={m.value}
            type="button"
            role="radio"
            aria-checked={mode === m.value}
            onClick={() => setMode(m.value)}
            className={cn("h-9 rounded-md px-1 text-[0.8rem] font-medium text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:h-7", mode === m.value && "bg-card text-foreground shadow-sm")}
          >
            {m.label}
          </button>
        ))}
      </div>

      {mode === "INDIVIDUAL" ? (
        <div className="space-y-1.5">
          <MemberSelect members={people} value={owner} onChange={(e) => setOwner(e.target.value)} aria-label="Whose expense is this?" />
          <p className="text-[0.78rem] text-muted-foreground">
            Belongs to one person. It stays out of household totals, and is owed back if someone else paid. Everyone here can see it, so keep private spending in My expenses.
          </p>
        </div>
      ) : (
        <ul className="divide-y rounded-lg border">
          {people.map((p) => {
            const isIn = included.includes(p.id);
            return (
              <li key={p.id} className="flex min-h-11 items-center gap-3 px-3 py-1.5">
                {mode === "EQUAL" ? (
                  <label className="flex flex-1 items-center gap-2.5 py-1">
                    <Checkbox
                      checked={isIn}
                      onCheckedChange={(on) => setIncluded((list) => (on ? people.map((x) => x.id).filter((id) => id === p.id || list.includes(id)) : list.filter((id) => id !== p.id)))}
                    />
                    <span className="truncate">{p.name}</span>
                  </label>
                ) : (
                  <span className="flex-1 truncate">{p.name}</span>
                )}
                {mode === "EQUAL" && <span className="text-muted-foreground tabular-nums">{isIn ? formatPaise(equalShares[included.indexOf(p.id)] ?? 0) : "—"}</span>}
                {mode === "PERCENTAGE" && (
                  <>
                    <span className="text-[0.8rem] text-muted-foreground tabular-nums">{formatPaise(Math.round((total * parse(percent[p.id])) / 10_000))}</span>
                    <div className="relative w-24">
                      <Input inputMode="decimal" aria-label={`${p.name}’s percentage`} value={percent[p.id]} onChange={(e) => edit(p.id, e.target.value, 10_000, setPercent)} className="pr-7 text-right tabular-nums" />
                      <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-muted-foreground">%</span>
                    </div>
                  </>
                )}
                {mode === "CUSTOM" && (
                  <div className="relative w-32">
                    <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted-foreground">₹</span>
                    <Input inputMode="decimal" aria-label={`${p.name}’s share`} value={custom[p.id]} placeholder="0" onChange={(e) => edit(p.id, e.target.value, total, setCustom)} className="pl-7 text-right tabular-nums" />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {(mode === "PERCENTAGE" || mode === "CUSTOM") && target > 0 && left !== 0 && (
        <p className="text-[0.78rem] text-warning">
          {mode === "PERCENTAGE" ? `${Math.abs(left) / 100}%` : formatPaise(Math.abs(left))} {left > 0 ? "still to assign" : "too much"}
        </p>
      )}
      {error && <p className="text-[0.78rem] text-destructive">{error}</p>}
    </fieldset>
  );
}
