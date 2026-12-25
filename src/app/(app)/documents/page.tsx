import type { Metadata } from "next";
import { FileText, FolderLock, ImageIcon, Upload } from "lucide-react";
import { SearchFilter, SelectFilter } from "@/components/app/filters";
import { EmptyState, LinkTabs, Notice, PageHeader, Panel, Pill } from "@/components/app/primitives";
import { labelOptions } from "@/components/forms/options";
import { Button } from "@/components/ui/button";
import { DOCUMENT_CATEGORIES } from "@/lib/constants";
import { formatDate, todayISO } from "@/lib/dates";
import { oneOf, pick, type SearchParams } from "@/lib/search-params";
import { requirePageCtx } from "@/server/context";
import { env, features } from "@/server/env";
import { listDocuments } from "@/server/services/documents";
import { DocumentDialog, UploadDialog } from "./document-dialogs";

export const metadata: Metadata = { title: "Documents" };

type Category = keyof typeof DOCUMENT_CATEGORIES;

export default async function DocumentsPage({ searchParams }: { searchParams: SearchParams }) {
  const [ctx, params] = await Promise.all([requirePageCtx(), searchParams]);
  const view = oneOf(params.view, ["active", "removed"], "active");
  const q = pick(params.q);
  const wanted = pick(params.category);
  const category = wanted && wanted in DOCUMENT_CATEGORIES ? (wanted as Category) : undefined;
  const documents = await listDocuments(ctx, { q, category, deleted: view === "removed" });
  const upload = <UploadDialog category={category} maxMb={env.MAX_UPLOAD_MB} trigger={<Button disabled={!features.storage}><Upload /> Upload</Button>} />;

  return (
    <>
      <PageHeader title="Documents" description="Private to your household. Files open through links that expire within minutes.">{upload}</PageHeader>
      {!features.storage && <Notice tone="warn">File storage is not set up on this server yet, so uploads are off. The README explains how to connect it.</Notice>}
      <LinkTabs current={view} tabs={[{ value: "active", label: "Documents", href: "/documents" }, { value: "removed", label: "Removed", href: "/documents?view=removed" }]} />
      <div className="flex flex-wrap gap-2">
        <SearchFilter placeholder="Search documents" />
        <SelectFilter param="category" label="All categories" options={labelOptions(DOCUMENT_CATEGORIES)} />
      </div>
      <Panel flush>
        {documents.length === 0 ? (
          <EmptyState icon={FolderLock} title={q || category ? "No documents match" : view === "removed" ? "Nothing removed" : "No documents yet"}>
            {!q && !category && view === "active" && "Keep your rent agreement, bills and warranties here. Receipts you attach to expenses appear here too."}
          </EmptyState>
        ) : (
          <ul className="divide-y">
            {documents.map((d) => {
              const file = d.versions[0];
              const Icon = file.mimeType === "application/pdf" ? FileText : ImageIcon;
              return (
                <li key={d.id}>
                  <DocumentDialog
                    document={d}
                    deleted={view === "removed"}
                    trigger={
                      <button type="button" className="flex w-full items-center gap-3 px-4 py-3 text-left outline-none hover:bg-muted/60 focus-visible:bg-muted sm:px-5">
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent text-accent-foreground"><Icon className="size-4.5" aria-hidden /></span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{d.name}</span>
                          <span className="block truncate text-[0.82rem] text-muted-foreground">{DOCUMENT_CATEGORIES[d.category]} · {file.uploadedBy}, {formatDate(todayISO(new Date(file.uploadedAt)))}</span>
                        </span>
                        {d.versions.length > 1 && <Pill>{d.versions.length} versions</Pill>}
                      </button>
                    }
                  />
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </>
  );
}
