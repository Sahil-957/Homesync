"use client";

import type { ReactNode } from "react";
import { Download, ExternalLink, Pencil, Trash2, Undo2, Upload } from "lucide-react";
import { ActionButton } from "@/components/forms/action-button";
import { ActionForm, Field } from "@/components/forms/action-form";
import { FormDialog } from "@/components/forms/form-dialog";
import { FileInput, OptionSelect } from "@/components/forms/inputs";
import { labelOptions } from "@/components/forms/options";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DOCUMENT_CATEGORIES } from "@/lib/constants";
import { formatDateTime } from "@/lib/dates";
import { setDocumentDeleted, updateDocument, uploadDocument, uploadVersion } from "@/server/actions/home";
import type { DocumentDTO } from "@/server/services/documents";

export const fileSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

function DetailFields({ document, category }: { document?: DocumentDTO; category?: string }) {
  return (
    <>
      <Field name="name" label="Name"><Input name="name" defaultValue={document?.name} placeholder="Rent agreement 2026" /></Field>
      <Field name="category" label="Category"><OptionSelect name="category" defaultValue={document?.category ?? category ?? "RENT_AGREEMENT"} options={labelOptions(DOCUMENT_CATEGORIES)} /></Field>
      <Field name="notes" label="Notes" optional><Input name="notes" defaultValue={document?.notes ?? ""} /></Field>
    </>
  );
}

export function UploadDialog({ trigger, category, maxMb }: { trigger: ReactNode; category?: string; maxMb: number }) {
  return (
    <FormDialog title="Upload document" trigger={trigger} param="document">
      {(close) => (
        <ActionForm action={uploadDocument} submitLabel="Upload" successMessage="Document uploaded" onSuccess={close} onCancel={close}>
          <Field name="file" label="File" hint={`PDF, JPG, PNG or WebP, up to ${maxMb} MB. Large photos are made smaller for you.`}><FileInput label="Choose a file" /></Field>
          <DetailFields category={category} />
        </ActionForm>
      )}
    </FormDialog>
  );
}

export function DocumentDialog({ document, deleted, trigger }: { document: DocumentDTO; deleted: boolean; trigger: ReactNode }) {
  const current = document.versions[0];
  const url = `/api/files/${current.id}`;
  return (
    <FormDialog wide title={document.name} description={DOCUMENT_CATEGORIES[document.category]} trigger={trigger}>
      {(close) => (
        <>
          <div className="space-y-4 overflow-y-auto px-5 py-4 text-sm">
            <div className="overflow-hidden rounded-lg border bg-muted">
              {current.mimeType === "application/pdf" ? (
                <iframe src={url} title={`Preview of ${document.name}`} className="hidden h-[55dvh] w-full sm:block" />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element -- private, signed file that must not pass through the image cache
                <img src={url} alt={document.name} className="mx-auto max-h-[55dvh] object-contain" />
              )}
              {current.mimeType === "application/pdf" && <p className="px-4 py-6 text-center text-muted-foreground sm:hidden">Open the PDF to read it on your phone.</p>}
            </div>
            {document.notes && <p className="whitespace-pre-wrap">{document.notes}</p>}
            <div>
              <h3 className="mb-1 font-semibold">{document.versions.length > 1 ? `${document.versions.length} versions` : "File"}</h3>
              <ul className="divide-y rounded-lg border">
                {document.versions.map((v) => (
                  <li key={v.id} className="flex items-center gap-1 py-1.5 pr-1.5 pl-3">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{document.versions.length > 1 && `Version ${v.version}: `}{v.fileName}</span>
                      <span className="block truncate text-[0.8rem] text-muted-foreground">{v.uploadedBy}, {formatDateTime(v.uploadedAt)}, {fileSize(v.sizeBytes)}</span>
                    </span>
                    <Button asChild variant="ghost" size="icon-sm"><a href={`/api/files/${v.id}`} target="_blank" rel="noreferrer" aria-label={`Open version ${v.version}`}><ExternalLink /></a></Button>
                    <Button asChild variant="ghost" size="icon-sm"><a href={`/api/files/${v.id}?download`} aria-label={`Download version ${v.version}`}><Download /></a></Button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div className="flex flex-wrap justify-end gap-2 border-t px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {deleted ? (
              <ActionButton action={setDocumentDeleted} input={{ id: document.id, deleted: false }} successMessage="Document restored"><Undo2 /> Restore</ActionButton>
            ) : (
              <>
                <ActionButton variant="ghost" className="mr-auto" action={setDocumentDeleted} input={{ id: document.id, deleted: true }} successMessage="Document removed" confirm={{ title: "Remove this document?", body: "It moves to Removed, where either of you can restore it.", label: "Remove document" }}><Trash2 /> Remove</ActionButton>
                <EditDialog document={document} />
                <VersionDialog document={document} />
                <Button asChild className="sm:hidden"><a href={url} target="_blank" rel="noreferrer" onClick={close}><ExternalLink /> Open</a></Button>
              </>
            )}
          </div>
        </>
      )}
    </FormDialog>
  );
}

function EditDialog({ document }: { document: DocumentDTO }) {
  return (
    <FormDialog title="Edit document" trigger={<Button variant="outline"><Pencil /> Edit</Button>}>
      {(close) => (
        <ActionForm action={updateDocument} submitLabel="Save changes" successMessage="Document updated" onSuccess={close} onCancel={close}>
          <input type="hidden" name="id" value={document.id} />
          <DetailFields document={document} />
        </ActionForm>
      )}
    </FormDialog>
  );
}

function VersionDialog({ document }: { document: DocumentDTO }) {
  return (
    <FormDialog title="Upload a new version" description="The current file stays in the version history." trigger={<Button variant="outline"><Upload /> New version</Button>}>
      {(close) => (
        <ActionForm action={uploadVersion} submitLabel="Upload" successMessage="New version uploaded" onSuccess={close} onCancel={close}>
          <input type="hidden" name="id" value={document.id} />
          <Field name="file" label="File"><FileInput label="Choose a file" /></Field>
        </ActionForm>
      )}
    </FormDialog>
  );
}
