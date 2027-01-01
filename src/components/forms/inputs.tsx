"use client";

import { useRef, useState, type ComponentProps } from "react";
import { Paperclip, X } from "lucide-react";
import { cn } from "cn";
import { useFieldError } from "@/components/forms/action-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { labelOptions, namedOptions } from "@/components/forms/options";
import { PAYMENT_METHODS } from "@/lib/constants";
import { addDays } from "@/lib/dates";

export type Member = { id: string; name: string; active: boolean };

export function MoneyInput({ className, ...props }: ComponentProps<typeof Input>) {
  return (
    <div className={cn("relative", className)}>
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted-foreground" aria-hidden>
        ₹
      </span>
      <Input inputMode="decimal" autoComplete="off" placeholder="0" {...props} className="pl-7 tabular-nums" />
    </div>
  );
}

export function QtyInput(props: ComponentProps<typeof Input>) {
  return <Input inputMode="decimal" autoComplete="off" placeholder="0" {...props} className={cn("tabular-nums", props.className)} />;
}

export function OptionSelect({ options, empty, ...props }: Omit<ComponentProps<typeof NativeSelect>, "size"> & { options: { value: string; label: string }[]; empty?: string }) {
  return (
    <NativeSelect {...props}>
      {empty !== undefined && <NativeSelectOption value="">{empty}</NativeSelectOption>}
      {options.map((o) => (
        <NativeSelectOption key={o.value} value={o.value}>
          {o.label}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}


export function MemberSelect({ members, ...props }: Omit<ComponentProps<typeof OptionSelect>, "options"> & { members: Member[] }) {
  const keep = String(props.defaultValue ?? props.value ?? "");
  return <OptionSelect {...props} options={namedOptions(members.filter((m) => m.active || m.id === keep))} />;
}

export function PaymentSelect(props: Omit<ComponentProps<typeof OptionSelect>, "options">) {
  return <OptionSelect defaultValue="UPI" {...props} options={labelOptions(PAYMENT_METHODS)} />;
}

/** Today and yesterday in one tap, or any earlier day from the calendar. */
export function DayInput({ name, today, defaultValue = today, ...input }: { name: string; today: string; defaultValue?: string; id?: string; "aria-invalid"?: boolean; "aria-describedby"?: string }) {
  const [day, setDay] = useState(defaultValue);
  return (
    <div className="flex gap-1.5">
      {([["Today", today], ["Yesterday", addDays(today, -1)]] as const).map(([label, value]) => (
        <button
          key={value}
          type="button"
          aria-pressed={day === value}
          onClick={() => setDay(value)}
          className={cn("h-11 shrink-0 rounded-lg border px-3 text-[0.84rem] font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:h-9", day === value ? "border-primary/40 bg-accent text-accent-foreground" : "bg-card text-secondary-foreground hover:bg-muted")}
        >
          {label}
        </button>
      ))}
      <Input {...input} name={name} type="date" value={day} max={today} onChange={(e) => setDay(e.target.value)} className="min-w-0 flex-1" />
    </div>
  );
}

const MAX_EDGE = 2200;

/** Shrinks large phone photos before upload. Falls back to the original if anything fails. */
async function shrinkImage(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.size < 900_000) return file;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]*$/, ".jpg"), { type: "image/jpeg" });
  } catch {
    return file;
  }
}

export function FileInput({ id, label = "Attach a file", ...aria }: { id?: string; label?: string; "aria-invalid"?: boolean; "aria-describedby"?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState<string>();
  const error = useFieldError("file");

  return (
    <div>
      <input
        ref={input}
        id={id}
        name="file"
        type="file"
        accept="application/pdf,image/jpeg,image/png,image/webp"
        className="peer sr-only"
        {...aria}
        onChange={async (event) => {
          const file = event.target.files?.[0];
          setName(file?.name);
          if (!file) return;
          const smaller = await shrinkImage(file);
          if (smaller !== file && input.current) {
            const transfer = new DataTransfer();
            transfer.items.add(smaller);
            input.current.files = transfer.files;
          }
        }}
      />
      <div className={cn("flex min-h-11 items-center gap-2 rounded-lg border border-dashed border-input px-3 text-sm peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50 md:min-h-9", error && "border-destructive")}>
        <Paperclip className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <button type="button" tabIndex={-1} className="min-w-0 flex-1 truncate py-2 text-left text-muted-foreground" onClick={() => input.current?.click()}>
          {name ? <span className="text-foreground">{name}</span> : `${label} (PDF or photo)`}
        </button>
        {name && (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Remove file"
            onClick={() => {
              if (input.current) input.current.value = "";
              setName(undefined);
            }}
          >
            <X />
          </Button>
        )}
      </div>
    </div>
  );
}
