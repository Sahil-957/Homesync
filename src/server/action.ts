import "server-only";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { getPageCtx, type Ctx } from "@/server/context";
import { DomainError } from "@/server/errors";
import { flushPush } from "@/server/services/push";
import type { ActionResult } from "@/lib/action-result";

type Options = { adminOnly?: boolean; revalidate?: boolean };

/** Splits a submitted form into plain values and uploaded files. */
function readInput(input: unknown): { values: unknown; files: File[] } {
  if (!(input instanceof FormData)) return { values: input, files: [] };
  const values: Record<string, unknown> = {};
  const files: File[] = [];
  for (const [key, value] of input.entries()) {
    if (value instanceof File) {
      if (value.size > 0) files.push(value);
    } else if (!key.startsWith("$ACTION") && value !== "") {
      values[key] = value;
    }
  }
  return { values, files };
}

export function toFailure(error: unknown): ActionResult<never> {
  if (error instanceof DomainError) {
    return {
      ok: false,
      code: error.code,
      error: error.message,
      fieldErrors: error.field ? { [error.field]: error.message } : undefined,
    };
  }
  const reference = randomUUID().slice(0, 8);
  console.error(`[${reference}] Unexpected action failure`, error);
  return { ok: false, code: "UNEXPECTED", error: `Something went wrong and nothing was saved. Reference: ${reference}` };
}

/**
 * Every mutation goes through here: authenticate, verify household membership,
 * validate, run the service, refresh the UI. The household never comes from the client.
 */
export function defineAction<S extends z.ZodType, R>(
  schema: S,
  handler: (ctx: Ctx, input: z.output<S>, files: File[]) => Promise<R>,
  options: Options = {},
) {
  return async (input: FormData | z.input<S>): Promise<ActionResult<R>> => {
    try {
      const page = await getPageCtx();
      if (page === "signed-out") {
        return { ok: false, code: "UNAUTHENTICATED", error: "Your session has ended. Sign in again to continue." };
      }
      if (page === "no-household") {
        return { ok: false, code: "NO_HOUSEHOLD", error: "Create or join a household first." };
      }
      if (options.adminOnly && page.role !== "ADMIN") {
        return { ok: false, code: "FORBIDDEN", error: "Only a household admin can do this." };
      }

      const { values, files } = readInput(input);
      const parsed = schema.safeParse(values);
      if (!parsed.success) {
        const fieldErrors: Record<string, string> = {};
        for (const issue of parsed.error.issues) {
          const key = String(issue.path[0] ?? "form");
          fieldErrors[key] ??= issue.message;
        }
        return {
          ok: false,
          code: "VALIDATION",
          error: fieldErrors.form ?? Object.values(fieldErrors)[0] ?? "Check the highlighted fields.",
          fieldErrors,
        };
      }

      const ctx: Ctx = { householdId: page.householdId, memberId: page.memberId, role: page.role };
      const data = await handler(ctx, parsed.data, files);
      if (options.revalidate !== false) revalidatePath("/", "layout");
      after(() => flushPush(ctx.householdId));
      return { ok: true, data };
    } catch (error) {
      unstable_rethrow(error);
      return toFailure(error);
    }
  };
}
