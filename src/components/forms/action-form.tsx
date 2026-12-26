"use client";

import { cloneElement, createContext, useContext, useId, useRef, useState, useTransition, type ReactElement, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import type { ActionResult } from "@/lib/action-result";
import { uuid } from "@/lib/uuid";

const FieldErrors = createContext<Record<string, string>>({});
export const useFieldError = (name: string) => useContext(FieldErrors)[name];

/** A failure the user may choose to override. Confirming resubmits with `field` set. */
export type Confirmable = Record<string, { field: string; title: string; confirmLabel: string }>;

type Props<T> = {
  action: (form: FormData) => Promise<ActionResult<T>>;
  children: ReactNode;
  submitLabel: string;
  successMessage?: string;
  onSuccess?: (data: T) => void;
  onCancel?: () => void;
  confirmable?: Confirmable;
  /** Scrolling body with a fixed footer, for dialogs. */
  inDialog?: boolean;
  footer?: ReactNode;
};

export function ActionForm<T>({ action, children, submitLabel, successMessage, onSuccess, onCancel, confirmable, inDialog = true, footer }: Props<T>) {
  const form = useRef<HTMLFormElement>(null);
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string>();
  const [question, setQuestion] = useState<{ code: string; text: string }>();
  // One key per open form, so a double tap or a retry cannot save twice.
  const [idempotencyKey] = useState(uuid);

  function submit(extra: Record<string, string> = {}) {
    if (!form.current || pending) return;
    const data = new FormData(form.current);
    for (const [key, value] of Object.entries(extra)) data.set(key, value);
    startTransition(async () => {
      let result: ActionResult<T>;
      try {
        result = await action(data);
      } catch (error) {
        // Redirects from server actions pass through as errors that Next.js must see.
        if (typeof (error as { digest?: unknown })?.digest === "string") throw error;
        result = { ok: false, code: "NETWORK", error: "Could not reach HomeSync. Check your connection and try again." };
      }
      if (!result) return;
      if (result.ok) {
        setErrors({});
        setMessage(undefined);
        const warning = (result.data as { warning?: string } | undefined)?.warning;
        if (warning) toast.warning(warning, { duration: 8000 });
        else if (successMessage) toast.success(successMessage);
        onSuccess?.(result.data);
        return;
      }
      if (confirmable?.[result.code]) {
        setQuestion({ code: result.code, text: result.error });
        return;
      }
      const fieldErrors = result.fieldErrors ?? {};
      setErrors(fieldErrors);
      setMessage(result.error);
      requestAnimationFrame(() => form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus());
    });
  }

  const confirm = question && confirmable?.[question.code];

  return (
    <FieldErrors.Provider value={errors}>
      <form
        ref={form}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
          submit();
        }}
        className={cn(inDialog && "flex min-h-0 flex-1 flex-col")}
      >
        <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
        <div className={cn("space-y-4", inDialog && "flex-1 overflow-y-auto overscroll-contain px-5 py-4")}>{children}</div>
        <div className={cn("mt-5", inDialog && "mt-0 border-t bg-card px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]")}>
          {message && (
            <p role="alert" className="mb-3 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger-soft-foreground">
              {message}
            </p>
          )}
          <div className={cn("flex items-center gap-2", inDialog && "justify-end")}>
            {footer && <div className="mr-auto">{footer}</div>}
            {onCancel && (
              <Button type="button" variant="ghost" onClick={onCancel} disabled={pending}>
                Cancel
              </Button>
            )}
            <Button type="submit" disabled={pending} aria-busy={pending} className={cn(!inDialog && "flex-1 sm:flex-none")}>
              {pending && <Loader2 className="animate-spin" aria-hidden />}
              {submitLabel}
            </Button>
          </div>
        </div>
      </form>
      <AlertDialog open={Boolean(question)} onOpenChange={(open) => !open && setQuestion(undefined)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm?.title}</AlertDialogTitle>
            <AlertDialogDescription>{question?.text}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Go back</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const field = confirm?.field;
                setQuestion(undefined);
                if (field) submit({ [field]: "true" });
              }}
            >
              {confirm?.confirmLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </FieldErrors.Provider>
  );
}

type ControlProps = { id?: string; "aria-invalid"?: boolean; "aria-describedby"?: string };

/** Label, control, hint and error, wired together for assistive technology. */
export function Field({ name, label, hint, optional, children, className }: { name: string; label: string; hint?: ReactNode; optional?: boolean; children: ReactElement<ControlProps>; className?: string }) {
  const id = useId();
  const error = useFieldError(name);
  const noteId = `${id}-note`;
  return (
    <div className={cn("min-w-0 space-y-1.5", className)}>
      <Label htmlFor={id} className="text-[0.82rem]">
        {label}
        {optional && <span className="font-normal text-muted-foreground">(optional)</span>}
      </Label>
      {cloneElement(children, { id, "aria-invalid": Boolean(error) || undefined, "aria-describedby": error || hint ? noteId : undefined })}
      {(error || hint) && (
        <p id={noteId} className={cn("text-[0.78rem]", error ? "text-destructive" : "text-muted-foreground")}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

export function FieldRow({ children }: { children: ReactNode }) {
  return <div className="grid gap-4 sm:grid-cols-2">{children}</div>;
}
