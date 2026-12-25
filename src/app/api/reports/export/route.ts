import { z } from "zod";
import { zDate } from "@/lib/validation";
import { getPageCtx } from "@/server/context";
import { EXPORTS, exportRows, toCsv, type ExportName } from "@/server/services/reports";

const query = z.object({
  type: z.enum(Object.keys(EXPORTS) as [ExportName, ...ExportName[]]),
  from: zDate,
  to: zDate,
});

export async function GET(request: Request) {
  const ctx = await getPageCtx();
  if (typeof ctx === "string") return new Response("Sign in to export reports.", { status: 401 });
  const parsed = query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return new Response("Choose a report and a valid date range.", { status: 400 });
  const { type, from, to } = parsed.data;
  const csv = toCsv(await exportRows(ctx, type, { from, to }));
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="homesync-${type}-${from}-to-${to}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
