import { z } from "zod";
import { getPageCtx } from "@/server/context";
import { DomainError } from "@/server/errors";
import { getDownloadUrl } from "@/server/services/documents";

/** Checks membership, then redirects to a link that expires within minutes. */
export async function GET(request: Request, { params }: { params: Promise<{ versionId: string }> }) {
  const ctx = await getPageCtx();
  if (typeof ctx === "string") return new Response("Sign in to view this file.", { status: 401 });
  const id = z.uuid().safeParse((await params).versionId);
  if (!id.success) return new Response("File not found.", { status: 404 });
  try {
    const inline = new URL(request.url).searchParams.get("download") === null;
    const url = await getDownloadUrl(ctx, id.data, inline);
    return new Response(null, { status: 302, headers: { Location: url, "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof DomainError) return new Response(error.message, { status: error.code === "NOT_FOUND" ? 404 : 503 });
    console.error("File link failed", error);
    return new Response("The file could not be opened.", { status: 500 });
  }
}
