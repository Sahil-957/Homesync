import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { DocumentCategory } from "@/generated/prisma/enums";
import { DOCUMENT_CATEGORIES } from "@/lib/constants";
import { zEnum, zOptText, zText } from "@/lib/validation";
import { audit } from "@/server/audit";
import type { Ctx } from "@/server/context";
import { db, transaction, type Tx } from "@/server/db";
import { env } from "@/server/env";
import { DomainError, notFound } from "@/server/errors";
import { storage } from "@/server/storage";

const FILE_TYPES = [
  { mimeType: "application/pdf", extension: "pdf", matches: (b: Buffer) => b.subarray(0, 5).toString("latin1") === "%PDF-" },
  { mimeType: "image/jpeg", extension: "jpg", matches: (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mimeType: "image/png", extension: "png", matches: (b: Buffer) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mimeType: "image/webp", extension: "webp", matches: (b: Buffer) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP" },
] as const;

/** Decides the type from the file's own bytes. The name and declared type are not trusted. */
export function detectFileType(body: Buffer) {
  return FILE_TYPES.find((type) => type.matches(body)) ?? null;
}

async function readUpload(file: File) {
  if (file.size > env.MAX_UPLOAD_MB * 1024 * 1024) {
    throw new DomainError("FILE_TOO_LARGE", `“${file.name}” is larger than ${env.MAX_UPLOAD_MB} MB.`, "file");
  }
  const body = Buffer.from(await file.arrayBuffer());
  const type = detectFileType(body);
  if (!type) throw new DomainError("FILE_TYPE", `“${file.name}” is not a PDF, JPG, PNG or WebP file.`, "file");
  const baseName = file.name.replace(/\.[^.]*$/, "").replace(/[\\/:*?"<>|\p{Cc}]/gu, " ").trim().slice(0, 100) || "document";
  return { body, type, fileName: `${baseName}.${type.extension}`, sha256: createHash("sha256").update(body).digest("hex") };
}

/** Stores the file first, then its record. If the record fails, the file is removed again. */
async function storeVersion<T>(
  ctx: Ctx,
  file: File,
  record: (tx: Tx, version: { storageKey: string; fileName: string; mimeType: string; sizeBytes: number; sha256: string; uploadedById: string }) => Promise<T>,
): Promise<T> {
  const upload = await readUpload(file);
  const storageKey = `households/${ctx.householdId}/${randomUUID()}.${upload.type.extension}`;
  await storage().put(storageKey, upload.body, upload.type.mimeType);
  try {
    return await transaction((tx) =>
      record(tx, {
        storageKey,
        fileName: upload.fileName,
        mimeType: upload.type.mimeType,
        sizeBytes: upload.body.length,
        sha256: upload.sha256,
        uploadedById: ctx.memberId,
      }),
    );
  } catch (error) {
    await storage().remove(storageKey).catch((cleanup) => console.error("Could not remove an orphaned upload", cleanup));
    throw error;
  }
}

/** Records a document can hang from. Each is checked against the household. */
export type DocumentLink = { expenseId?: string; billPaymentId?: string; rentRecordId?: string; assetId?: string; maintenanceTaskId?: string };

async function assertLink(tx: Tx, ctx: Ctx, link: DocumentLink) {
  const owned = (id: string) => ({ where: { id, householdId: ctx.householdId } });
  if (link.expenseId && !(await tx.expense.count(owned(link.expenseId)))) throw notFound("That expense");
  if (link.billPaymentId && !(await tx.billPayment.count(owned(link.billPaymentId)))) throw notFound("That bill");
  if (link.rentRecordId && !(await tx.rentRecord.count(owned(link.rentRecordId)))) throw notFound("That rent agreement");
  if (link.assetId && !(await tx.asset.count(owned(link.assetId)))) throw notFound("That appliance");
  if (link.maintenanceTaskId && !(await tx.maintenanceTask.count(owned(link.maintenanceTaskId)))) throw notFound("That task");
}

export const documentSchema = z.object({
  name: zText("a document name", 120),
  category: zEnum(DOCUMENT_CATEGORIES),
  notes: zOptText(500),
});

export async function createDocument(
  ctx: Ctx,
  file: File | undefined,
  input: { name: string; category: DocumentCategory; notes?: string },
  link: DocumentLink = {},
): Promise<{ id: string }> {
  if (!file) throw new DomainError("NO_FILE", "Choose a file to upload.", "file");
  return storeVersion(ctx, file, async (tx, version) => {
    await assertLink(tx, ctx, link);
    const { expenseId, ...direct } = link;
    const document = await tx.document.create({
      data: {
        householdId: ctx.householdId,
        name: input.name,
        category: input.category,
        notes: input.notes,
        ...direct,
        versions: { create: { version: 1, ...version } },
        ...(expenseId && { expenseAttachment: { create: { expenseId } } }),
      },
      select: { id: true },
    });
    await audit(tx, ctx, {
      action: "document.uploaded",
      entityType: "Document",
      entityId: document.id,
      summary: `Uploaded “${input.name}”`,
    });
    return document;
  });
}

export async function addVersion(ctx: Ctx, id: string, file: File | undefined): Promise<void> {
  if (!file) throw new DomainError("NO_FILE", "Choose a file to upload.", "file");
  await storeVersion(ctx, file, async (tx, version) => {
    await tx.$queryRaw`SELECT "id" FROM "Document" WHERE "id" = ${id}::uuid AND "householdId" = ${ctx.householdId}::uuid FOR UPDATE`;
    const document = await tx.document.findFirst({ where: { id, householdId: ctx.householdId, deletedAt: null } });
    if (!document) throw notFound("That document");
    const next = document.currentVersion + 1;
    await tx.documentVersion.create({ data: { documentId: id, version: next, ...version } });
    await tx.document.update({ where: { id }, data: { currentVersion: next } });
    await audit(tx, ctx, {
      action: "document.version_added",
      entityType: "Document",
      entityId: id,
      summary: `Uploaded version ${next} of “${document.name}”`,
    });
  });
}

/**
 * Attaches uploads to a record that is already saved. A failed upload is reported
 * as a warning, so it never costs the user the financial entry itself.
 */
export async function attachFiles(ctx: Ctx, files: File[], category: DocumentCategory, name: string, link: DocumentLink): Promise<string | undefined> {
  for (const [index, file] of files.entries()) {
    try {
      await createDocument(ctx, file, { name: files.length > 1 ? `${name} (${index + 1})` : name, category }, link);
    } catch (error) {
      if (error instanceof DomainError) return `Saved, but the file was not attached. ${error.message}`;
      console.error("Attachment failed", error);
      return "Saved, but the file could not be attached. Try adding it again.";
    }
  }
  return undefined;
}

export async function updateDocument(ctx: Ctx, id: string, input: z.output<typeof documentSchema>): Promise<void> {
  await transaction(async (tx) => {
    const updated = await tx.document.updateMany({
      where: { id, householdId: ctx.householdId, deletedAt: null },
      data: { name: input.name, category: input.category, notes: input.notes ?? null },
    });
    if (!updated.count) throw notFound("That document");
    await audit(tx, ctx, { action: "document.updated", entityType: "Document", entityId: id, summary: `Edited the document “${input.name}”` });
  });
}

/** Hides the document. The stored file stays, so an accidental removal can be reversed. */
export async function setDocumentDeleted(ctx: Ctx, id: string, deleted: boolean): Promise<void> {
  await transaction(async (tx) => {
    const document = await tx.document.findFirst({ where: { id, householdId: ctx.householdId } });
    if (!document) throw notFound("That document");
    await tx.document.update({ where: { id }, data: { deletedAt: deleted ? new Date() : null } });
    await audit(tx, ctx, {
      action: deleted ? "document.deleted" : "document.restored",
      entityType: "Document",
      entityId: id,
      summary: `${deleted ? "Removed" : "Restored"} the document “${document.name}”`,
    });
  });
}

export async function listDocuments(ctx: Ctx, filters: { q?: string; category?: DocumentCategory; deleted?: boolean } = {}) {
  const rows = await db.document.findMany({
    where: {
      householdId: ctx.householdId,
      deletedAt: filters.deleted ? { not: null } : null,
      category: filters.category,
      ...(filters.q && { name: { contains: filters.q, mode: "insensitive" } }),
    },
    include: { versions: { include: { uploadedBy: { select: { displayName: true } } }, orderBy: { version: "desc" } } },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  return rows.map((d) => ({
    id: d.id,
    name: d.name,
    category: d.category,
    notes: d.notes,
    versions: d.versions.map((v) => ({
      id: v.id,
      version: v.version,
      fileName: v.fileName,
      mimeType: v.mimeType,
      sizeBytes: v.sizeBytes,
      uploadedBy: v.uploadedBy.displayName,
      uploadedAt: v.createdAt.toISOString(),
    })),
  }));
}
export type DocumentDTO = Awaited<ReturnType<typeof listDocuments>>[number];

/** A short-lived link to one file version, only for members of its household. */
export async function getDownloadUrl(ctx: Ctx, versionId: string, inline: boolean): Promise<string> {
  const version = await db.documentVersion.findFirst({
    where: { id: versionId, document: { householdId: ctx.householdId } },
    select: { storageKey: true, fileName: true, mimeType: true },
  });
  if (!version) throw notFound("That file");
  return storage().signedUrl(version.storageKey, { fileName: version.fileName, mimeType: version.mimeType, inline });
}
