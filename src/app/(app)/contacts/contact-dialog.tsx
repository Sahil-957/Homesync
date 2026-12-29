"use client";

import { useState, type ReactNode } from "react";
import { ActionForm, Field, FieldRow } from "@/components/forms/action-form";
import { FormDialog } from "@/components/forms/form-dialog";
import { Suggestions } from "@/components/forms/suggestions";
import { Input } from "@/components/ui/input";
import { saveContact } from "@/server/actions/house";
import type { ContactDTO } from "@/server/services/contacts";

const ROLES = ["Electrician", "Plumber", "Gas agency", "Society office", "Security gate", "Water supply", "AC repair", "Doctor"];

export function ContactDialog({ contact, trigger, param }: { contact?: ContactDTO; trigger: ReactNode; param?: string }) {
  return (
    <FormDialog title={contact ? "Edit contact" : "Add a contact"} trigger={trigger} param={param}>
      {(close) => <ContactForm contact={contact} close={close} />}
    </FormDialog>
  );
}

function ContactForm({ contact, close }: { contact?: ContactDTO; close: () => void }) {
  const [role, setRole] = useState(contact?.role ?? "");
  return (
    <ActionForm action={saveContact} submitLabel={contact ? "Save changes" : "Add contact"} successMessage="Contact saved" onSuccess={close} onCancel={close}>
      {contact && <input type="hidden" name="id" value={contact.id} />}
      <Field name="role" label="What do they do?">
        <Input name="role" value={role} onChange={(e) => setRole(e.target.value)} autoFocus={!contact} />
      </Field>
      {!role && <Suggestions label="Common contacts" items={ROLES} onPick={setRole} />}
      <FieldRow>
        <Field name="name" label="Name">
          <Input name="name" defaultValue={contact?.name} />
        </Field>
        <Field name="phone" label="Phone">
          <Input name="phone" type="tel" defaultValue={contact?.phone} />
        </Field>
      </FieldRow>
      <Field name="notes" label="Notes" optional>
        <Input name="notes" defaultValue={contact?.notes ?? ""} placeholder="Comes after 6 pm" />
      </Field>
    </ActionForm>
  );
}
