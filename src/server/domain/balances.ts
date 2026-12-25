export type MemberBalance = {
  memberId: string;
  /** Household expenses this member paid for. */
  paid: number;
  /** This member's share of household expenses. */
  share: number;
  settlementsSent: number;
  settlementsReceived: number;
  /** Positive: the others owe this member. Negative: this member owes. */
  net: number;
};

export type Transfer = { fromId: string; toId: string; amount: number };

type Amounts = Map<string, number>;

/** All values are paise. */
export function computeBalances(input: {
  memberIds: string[];
  paid: Amounts;
  shares: Amounts;
  sent: Amounts;
  received: Amounts;
}): MemberBalance[] {
  return input.memberIds.map((memberId) => {
    const paid = input.paid.get(memberId) ?? 0;
    const share = input.shares.get(memberId) ?? 0;
    const settlementsSent = input.sent.get(memberId) ?? 0;
    const settlementsReceived = input.received.get(memberId) ?? 0;
    return {
      memberId,
      paid,
      share,
      settlementsSent,
      settlementsReceived,
      net: paid - share + settlementsSent - settlementsReceived,
    };
  });
}

/** Smallest practical set of payments that brings every balance to zero. */
export function suggestTransfers(balances: Pick<MemberBalance, "memberId" | "net">[]): Transfer[] {
  const byAmount = (a: { left: number; id: string }, b: { left: number; id: string }) =>
    b.left - a.left || a.id.localeCompare(b.id);
  const debtors = balances
    .filter((b) => b.net < 0)
    .map((b) => ({ id: b.memberId, left: -b.net }))
    .sort(byAmount);
  const creditors = balances
    .filter((b) => b.net > 0)
    .map((b) => ({ id: b.memberId, left: b.net }))
    .sort(byAmount);

  const transfers: Transfer[] = [];
  let d = 0;
  let c = 0;
  while (d < debtors.length && c < creditors.length) {
    const amount = Math.min(debtors[d].left, creditors[c].left);
    if (amount > 0) transfers.push({ fromId: debtors[d].id, toId: creditors[c].id, amount });
    debtors[d].left -= amount;
    creditors[c].left -= amount;
    if (debtors[d].left === 0) d += 1;
    if (creditors[c].left === 0) c += 1;
  }
  return transfers;
}
