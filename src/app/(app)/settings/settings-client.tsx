"use client";

import { useEffect, useState, useTransition } from "react";
import { Copy, Eye, EyeOff, Link2, Loader2, Pencil, Plus, Share2, X } from "lucide-react";
import { toast } from "sonner";
import { ActionButton } from "@/components/forms/action-button";
import { ActionForm, Field, FieldRow } from "@/components/forms/action-form";
import { FormDialog } from "@/components/forms/form-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { authClient } from "@/lib/auth-client";
import { formatDate, todayISO } from "@/lib/dates";
import { hasPush, isPushSupported, subscribeToPush, unsubscribeFromPush } from "@/lib/push-client";
import { createInviteLink, createLocation, deleteLocation, removePushSubscription, saveCategory, savePushSubscription, setCategoryActive, updateHousehold, updateProfile } from "@/server/actions/household";

export function InviteButton({ household }: { household: string }) {
  const [pending, startTransition] = useTransition();
  const [invite, setInvite] = useState<{ url: string; expiresAt: string }>();
  if (!invite) {
    return (
      <Button
        variant="outline"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await createInviteLink({});
            if (result.ok) setInvite(result.data);
            else toast.error(result.error);
          })
        }
      >
        {pending ? <Loader2 className="animate-spin" /> : <Link2 />} Create invite link
      </Button>
    );
  }
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <Input readOnly aria-label="Invite link" value={invite.url} onFocus={(e) => e.target.select()} />
        <Button
          variant="outline"
          size="icon"
          aria-label="Copy invite link"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(invite.url);
              toast.success("Invite link copied");
            } catch {
              toast.error("Select the link and copy it yourself.");
            }
          }}
        >
          <Copy />
        </Button>
        {typeof navigator !== "undefined" && "share" in navigator && (
          <Button variant="outline" size="icon" aria-label="Share invite link" onClick={() => navigator.share({ title: "Join us on HomeSync", text: `Join ${household} on HomeSync`, url: invite.url }).catch(() => {})}>
            <Share2 />
          </Button>
        )}
      </div>
      <p className="text-[0.82rem] text-muted-foreground">Works once, until {formatDate(todayISO(new Date(invite.expiresAt)))}. Creating another link cancels this one.</p>
    </div>
  );
}

type HouseholdSettings = { name: string; address: string | null; billReminderDays: number; expiryAlertDays: number; warrantyAlertDays: number };

export function HouseholdForm({ household: h }: { household: HouseholdSettings }) {
  return (
    <ActionForm action={updateHousehold} inDialog={false} submitLabel="Save household" successMessage="Household settings saved">
      <FieldRow>
        <Field name="name" label="Household name"><Input name="name" defaultValue={h.name} /></Field>
        <Field name="address" label="Address" optional><Input name="address" defaultValue={h.address ?? ""} /></Field>
      </FieldRow>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field name="billReminderDays" label="Remind about bills" hint="Days before the due date"><Input name="billReminderDays" type="number" min={0} max={30} defaultValue={h.billReminderDays} /></Field>
        <Field name="expiryAlertDays" label="Remind about expiry" hint="Days before food expires"><Input name="expiryAlertDays" type="number" min={0} max={60} defaultValue={h.expiryAlertDays} /></Field>
        <Field name="warrantyAlertDays" label="Remind about warranties" hint="Days before they end"><Input name="warrantyAlertDays" type="number" min={0} max={180} defaultValue={h.warrantyAlertDays} /></Field>
      </div>
    </ActionForm>
  );
}

export function ProfileForm({ displayName }: { displayName: string }) {
  return (
    <ActionForm action={updateProfile} inDialog={false} submitLabel="Save name" successMessage="Name updated">
      <Field name="displayName" label="Name shown to your household"><Input name="displayName" defaultValue={displayName} maxLength={40} /></Field>
    </ActionForm>
  );
}

export function PasswordForm() {
  const [round, setRound] = useState(0);
  return (
    <ActionForm
      key={round}
      inDialog={false}
      submitLabel="Change password"
      successMessage="Password changed. Other devices were signed out."
      onSuccess={() => setRound((n) => n + 1)}
      action={async (form) => {
        const currentPassword = String(form.get("currentPassword") ?? "");
        const newPassword = String(form.get("newPassword") ?? "");
        const invalid = (field: string, error: string) => ({ ok: false as const, code: "VALIDATION", error, fieldErrors: { [field]: error } });
        if (!currentPassword) return invalid("currentPassword", "Enter your current password.");
        if (newPassword.length < 10) return invalid("newPassword", "Use at least 10 characters.");
        const { error } = await authClient.changePassword({ currentPassword, newPassword, revokeOtherSessions: true });
        if (!error) return { ok: true as const, data: null };
        return error.code === "INVALID_PASSWORD" ? invalid("currentPassword", "That is not your current password.") : { ok: false as const, code: "AUTH", error: error.message ?? "The password was not changed." };
      }}
    >
      <FieldRow>
        <Field name="currentPassword" label="Current password"><Input name="currentPassword" type="password" autoComplete="current-password" /></Field>
        <Field name="newPassword" label="New password" hint="At least 10 characters."><Input name="newPassword" type="password" autoComplete="new-password" /></Field>
      </FieldRow>
    </ActionForm>
  );
}

type PushState = "unsupported" | "on" | "off";

/** Turns push messages on or off for this browser only. */
export function PushToggle({ publicKey }: { publicKey: string }) {
  const [state, setState] = useState<PushState | "loading">("loading");
  const [pending, startTransition] = useTransition();
  useEffect(() => {
    let live = true;
    const check = async (): Promise<PushState> => (!isPushSupported() ? "unsupported" : (await hasPush()) ? "on" : "off");
    check()
      .catch((): PushState => "unsupported")
      .then((next) => live && setState(next));
    return () => {
      live = false;
    };
  }, []);
  if (state === "unsupported") {
    return <p className="text-sm text-muted-foreground">This browser cannot show push messages. On an iPhone, add HomeSync to the Home Screen first and open it from there.</p>;
  }
  return (
    <label className="flex items-center justify-between gap-4">
      <span>
        <span className="block font-medium">Push messages on this device</span>
        <span className="block text-[0.82rem] text-muted-foreground">Reminders arrive even when HomeSync is closed.</span>
      </span>
      <Switch
        checked={state === "on"}
        disabled={state === "loading" || pending}
        onCheckedChange={(on) =>
          startTransition(async () => {
            try {
              if (on) {
                const { endpoint, keys } = await subscribeToPush(publicKey);
                const result = await savePushSubscription({ endpoint: endpoint ?? "", keys: { p256dh: keys?.p256dh ?? "", auth: keys?.auth ?? "" }, userAgent: navigator.userAgent.slice(0, 300) });
                if (!result.ok) {
                  await unsubscribeFromPush();
                  throw new Error(result.error);
                }
              } else {
                const endpoint = await unsubscribeFromPush();
                if (endpoint) await removePushSubscription({ endpoint });
              }
              setState(on ? "on" : "off");
              toast.success(on ? "Push messages are on" : "Push messages are off");
            } catch (error) {
              toast.error(error instanceof Error ? error.message : "Push messages could not be changed.");
            }
          })
        }
      />
    </label>
  );
}

type Category = { id: string; name: string; systemKey: string | null; isSupply: boolean; active: boolean };

export function CategoryList({ kind, categories }: { kind: "EXPENSE" | "INVENTORY"; categories: Category[] }) {
  return (
    <>
      <ul className="divide-y">
        {categories.map((c) => (
          <li key={c.id} className="flex min-h-11 items-center gap-1 py-1 pr-2 pl-4 sm:pl-5">
            <span className="min-w-0 flex-1 truncate text-sm">
              <span className={c.active ? undefined : "text-muted-foreground line-through"}>{c.name}</span>
              {c.isSupply && <span className="text-[0.8rem] text-muted-foreground"> · supplies</span>}
            </span>
            <CategoryDialog kind={kind} category={c} />
            {!c.systemKey && (
              <ActionButton variant="ghost" size="icon-sm" aria-label={c.active ? `Hide ${c.name}` : `Show ${c.name}`} action={setCategoryActive} input={{ id: c.id, active: !c.active }} successMessage={c.active ? "Category hidden from new entries" : "Category is back"}>
                {c.active ? <EyeOff /> : <Eye />}
              </ActionButton>
            )}
          </li>
        ))}
      </ul>
      <div className="border-t px-4 py-3 sm:px-5"><CategoryDialog kind={kind} /></div>
    </>
  );
}

function CategoryDialog({ kind, category }: { kind: "EXPENSE" | "INVENTORY"; category?: Category }) {
  return (
    <FormDialog
      title={category ? "Edit category" : "Add category"}
      trigger={category ? <Button variant="ghost" size="icon-sm" aria-label={`Edit ${category.name}`}><Pencil /></Button> : <Button variant="outline" size="sm"><Plus /> Add category</Button>}
    >
      {(close) => (
        <ActionForm action={saveCategory} submitLabel="Save" successMessage="Category saved" onSuccess={close} onCancel={close}>
          <input type="hidden" name="kind" value={kind} />
          {category && <input type="hidden" name="id" value={category.id} />}
          <Field name="name" label="Name"><Input name="name" defaultValue={category?.name} autoFocus /></Field>
          {kind === "INVENTORY" && (
            <label className="flex items-center gap-2.5 text-sm"><Checkbox name="isSupply" defaultChecked={category?.isSupply} /> Household supplies, not food</label>
          )}
        </ActionForm>
      )}
    </FormDialog>
  );
}

export function LocationList({ locations }: { locations: { id: string; name: string }[] }) {
  const [round, setRound] = useState(0);
  return (
    <div className="space-y-4">
      <ul className="flex flex-wrap gap-2">
        {locations.map((l) => (
          <li key={l.id} className="inline-flex items-center gap-1 rounded-full border py-0.5 pr-0.5 pl-3 text-sm">
            {l.name}
            <ActionButton variant="ghost" size="icon-xs" className="rounded-full" aria-label={`Delete ${l.name}`} action={deleteLocation} input={{ id: l.id }} successMessage="Location deleted" confirm={{ title: `Delete ${l.name}?`, body: "Items kept there stay in your inventory without a location.", label: "Delete location" }}><X /></ActionButton>
          </li>
        ))}
      </ul>
      <ActionForm key={round} action={createLocation} inDialog={false} submitLabel="Add location" onSuccess={() => setRound((n) => n + 1)}>
        <Field name="name" label="New location"><Input name="name" placeholder="Balcony cupboard" /></Field>
      </ActionForm>
    </div>
  );
}
