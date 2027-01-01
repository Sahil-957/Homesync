"use client";

import { Suspense, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { cn } from "cn";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

type Props = {
  title: string;
  description?: string;
  trigger?: ReactNode;
  /** Opens when the address has ?open=<param>, so quick actions and shortcuts can link here. */
  param?: string;
  wide?: boolean;
  /** Does not focus the first field, so a phone keyboard stays closed. For dialogs that are mostly tapped. */
  tapFirst?: boolean;
  /** Mounted only while open, so every opening starts from fresh values. */
  children: (close: () => void) => ReactNode;
};

export function FormDialog(props: Props) {
  // Only dialogs that read the address need the search-params boundary.
  return props.param ? (
    <Suspense fallback={props.trigger}>
      <LinkedDialog {...props} param={props.param} />
    </Suspense>
  ) : (
    <PlainDialog {...props} />
  );
}

function PlainDialog(props: Props) {
  const [open, setOpen] = useState(false);
  return <DialogShell {...props} open={open} setOpen={setOpen} />;
}

function LinkedDialog({ param, ...props }: Props & { param: string }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const linked = search.get("open") === param;
  // Closes at once, without waiting for the address to change.
  const [dismissed, setDismissed] = useState(false);
  if (dismissed && !linked) setDismissed(false);
  return (
    <DialogShell
      {...props}
      open={open || (linked && !dismissed)}
      setOpen={(next) => {
        setOpen(next);
        if (!next && linked) {
          setDismissed(true);
          const rest = new URLSearchParams(search);
          rest.delete("open");
          router.replace(rest.size ? `${pathname}?${rest}` : pathname, { scroll: false });
        }
      }}
    />
  );
}

function DialogShell({ title, description, trigger, wide, tapFirst, children, open, setOpen }: Props & { open: boolean; setOpen: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent
        className={cn(wide && "sm:max-w-3xl")}
        onOpenAutoFocus={
          tapFirst
            ? (event) => {
                event.preventDefault();
                (event.currentTarget as HTMLElement).focus();
              }
            : undefined
        }
        {...(description ? {} : { "aria-describedby": undefined })}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {children(() => setOpen(false))}
      </DialogContent>
    </Dialog>
  );
}
