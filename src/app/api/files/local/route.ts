import { contentDisposition, readLocalSigned } from "@/server/storage";

/** Serves files from local disk, only through a valid, unexpired signature. */
export async function GET(request: Request) {
  const file = await readLocalSigned(new URL(request.url).searchParams.get("token") ?? "");
  if (!file) return new Response("This link has expired. Open the file again from HomeSync.", { status: 403 });
  return new Response(new Uint8Array(file.body), {
    headers: {
      "Content-Type": file.mimeType,
      "Content-Disposition": contentDisposition(file),
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'",
      "Cache-Control": "private, no-store",
    },
  });
}
