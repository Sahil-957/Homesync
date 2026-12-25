"use client";

import { useState, useTransition, type ComponentProps, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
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
import type { ActionResult } from "@/lib/action-result";

type Props<I> = Omit<ComponentProps<typeof Button>, "onClick"> & {
  action: (input: I) => Promise<ActionResult<unknown>>;
  input: I;
  successMessage?: string;
  /** Asks first. Use for anything that removes or reverses a record. */
  confirm?: { title: string; body: ReactNode; label: string };
  /** An error code the user may override, and the input to retry with. */
  override?: { code: string; title: string; label: string; input: I };
  redirectTo?: string;
  onSuccess?: () => void;
};

/** A button that runs one server action, with optional confirmation. */
export function ActionButton<I>({ action, input, successMessage, confirm, override, redirectTo, onSuccess, children, disabled, ...button }: Props<I>) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [asking, setAsking] = useState<"confirm" | "override">();
  const [reason, setReason] = useState("");

  function run(value: I) {
    startTransition(async () => {
      const result = await action(value).catch(
        (): ActionResult<never> => ({ ok: false, code: "NETWORK", error: "Could not reach HomeSync. Check your connection and try again." }),
      );
      if (result.ok) {
        if (successMessage) toast.success(successMessage);
        onSuccess?.();
        if (redirectTo) router.push(redirectTo);
      } else if (override && result.code === override.code) {
        setReason(result.error);
        setAsking("override");
      } else {
        toast.error(result.error);
      }
    });
  }

  return (
    <>
      <Button {...button} disabled={disabled || pending} aria-busy={pending} onClick={() => (confirm ? setAsking("confirm") : run(input))}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {pending && button.size?.startsWith("icon") ? null : children}
      </Button>
      <AlertDialog open={Boolean(asking)} onOpenChange={(open) => !open && setAsking(undefined)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{asking === "override" ? override?.title : confirm?.title}</AlertDialogTitle>
            <AlertDialogDescription>{asking === "override" ? reason : confirm?.body}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Go back</AlertDialogCancel>
            <AlertDialogAction
              variant={asking === "confirm" ? "destructive" : "default"}
              onClick={() => {
                const next = asking === "override" && override ? override.input : input;
                setAsking(undefined);
                run(next);
              }}
            >
              {asking === "override" ? override?.label : confirm?.label}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
