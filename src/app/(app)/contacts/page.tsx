import type { Metadata } from "next";
import Link from "next/link";
import { BookUser, Pencil, Plus, Trash2 } from "lucide-react";
import { ContactButtons } from "@/components/app/contact-buttons";
import { EmptyState, Initial, PageHeader, Panel } from "@/components/app/primitives";
import { ActionButton } from "@/components/forms/action-button";
import { Button } from "@/components/ui/button";
import { deleteContact } from "@/server/actions/house";
import { requirePageCtx } from "@/server/context";
import { linkedContacts, listContacts } from "@/server/services/contacts";
import { ContactDialog } from "./contact-dialog";

export const metadata: Metadata = { title: "Contacts" };

export default async function ContactsPage() {
  const ctx = await requirePageCtx();
  const [contacts, linked] = await Promise.all([listContacts(ctx), linkedContacts(ctx)]);

  return (
    <>
      <PageHeader title="Contacts" description="The people you call when something needs fixing, one tap away for both of you.">
        <ContactDialog param="contact" trigger={<Button><Plus /> Add contact</Button>} />
      </PageHeader>

      <Panel flush>
        {contacts.length === 0 ? (
          <EmptyState icon={BookUser} title="No contacts yet">Add the electrician, plumber, gas agency and society office before you need them.</EmptyState>
        ) : (
          <ul className="divide-y">
            {contacts.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-5">
                <Initial name={c.name} />
                <div className="min-w-0 flex-1 basis-40">
                  <p className="truncate font-medium">{c.name}</p>
                  <p className="text-[0.82rem] text-muted-foreground">{[c.role, c.phone, c.notes].filter(Boolean).join(" · ")}</p>
                </div>
                <div className="ml-auto flex items-center gap-1">
                  <ActionButton size="icon-sm" variant="ghost" aria-label={`Remove ${c.name}`} action={deleteContact} input={{ id: c.id }} successMessage="Contact removed" confirm={{ title: `Remove ${c.name}?`, body: "The number is deleted for both of you.", label: "Remove contact" }}><Trash2 /></ActionButton>
                  <ContactDialog contact={c} trigger={<Button size="icon-sm" variant="ghost" aria-label={`Edit ${c.name}`}><Pencil /></Button>} />
                  <ContactButtons name={c.name} phone={c.phone} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {linked.length > 0 && (
        <Panel title="From your other pages" flush>
          <ul className="divide-y">
            {linked.map((c) => (
              <li key={c.phone} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                <Initial name={c.name} />
                <Link href={c.href} className="min-w-0 flex-1 hover:underline">
                  <span className="block truncate font-medium">{c.name}</span>
                  <span className="block truncate text-[0.82rem] text-muted-foreground">{c.role} · {c.phone}</span>
                </Link>
                <ContactButtons name={c.name} phone={c.phone} />
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}
