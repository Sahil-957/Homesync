import { allocate } from "@/lib/money";
import { DomainError } from "@/server/errors";

export type SplitConfig =
  | { scope: "INDIVIDUAL"; ownerId: string }
  | { scope: "SHARED"; type: "EQUAL"; memberIds: string[] }
  | { scope: "SHARED"; type: "PERCENTAGE"; shares: { memberId: string; basisPoints: number }[] }
  | { scope: "SHARED"; type: "CUSTOM"; shares: { memberId: string; amountPaise: number }[] };

export type SplitLine = { memberId: string; amountPaise: number; percentage: string | null };

/** Turns a split configuration into one line per member, summing exactly to the total. */
export function computeSplits(totalPaise: number, config: SplitConfig): SplitLine[] {
  if (!Number.isSafeInteger(totalPaise) || totalPaise <= 0) {
    throw new DomainError("INVALID_AMOUNT", "Enter an amount greater than zero.");
  }
  if (config.scope === "INDIVIDUAL") {
    return [{ memberId: config.ownerId, amountPaise: totalPaise, percentage: null }];
  }

  const ids = config.type === "EQUAL" ? config.memberIds : config.shares.map((s) => s.memberId);
  if (ids.length === 0) throw new DomainError("INVALID_SPLIT", "Choose at least one person to share this with.");
  if (new Set(ids).size !== ids.length) {
    throw new DomainError("INVALID_SPLIT", "Each person can appear only once in a split.");
  }

  if (config.type === "EQUAL") {
    const amounts = allocate(totalPaise, ids.map(() => 1));
    return ids.map((memberId, i) => ({ memberId, amountPaise: amounts[i], percentage: null }));
  }

  if (config.type === "PERCENTAGE") {
    if (config.shares.some((s) => s.basisPoints < 0)) {
      throw new DomainError("INVALID_SPLIT", "Percentages cannot be negative.");
    }
    const sum = config.shares.reduce((a, s) => a + s.basisPoints, 0);
    if (sum !== 10_000) {
      throw new DomainError("INVALID_SPLIT", `Percentages must add up to 100%. They add up to ${sum / 100}%.`);
    }
    const amounts = allocate(totalPaise, config.shares.map((s) => s.basisPoints));
    return config.shares.map((s, i) => ({
      memberId: s.memberId,
      amountPaise: amounts[i],
      percentage: (s.basisPoints / 100).toFixed(2),
    }));
  }

  if (config.shares.some((s) => s.amountPaise < 0)) {
    throw new DomainError("INVALID_SPLIT", "Split amounts cannot be negative.");
  }
  const sum = config.shares.reduce((a, s) => a + s.amountPaise, 0);
  if (sum !== totalPaise) {
    throw new DomainError(
      "INVALID_SPLIT",
      `Split amounts add up to ₹${(sum / 100).toFixed(2)}, but the total is ₹${(totalPaise / 100).toFixed(2)}.`,
    );
  }
  return config.shares.map((s) => ({ memberId: s.memberId, amountPaise: s.amountPaise, percentage: null }));
}
