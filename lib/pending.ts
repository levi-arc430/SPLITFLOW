import { units, type Book, type Move } from "./ledger";

export type SubmittedTransfer = {
  hash: string;
  to: string;
  from: string;
  date: string;
  amount: string;
  member?: string;
};

export const paymentKey = (requestId: string) => "splitflow:5042:" + requestId;
// An outstanding send blocks new sends for this entire group, even when netting
// changes the recipient, amount or number of entries.
export const localRequestId = (groupId: string) => "device:" + groupId;

export function outstandingMove(
  group: Book,
  storage: Pick<Storage, "getItem">,
): Move | null {
  const raw = storage.getItem(paymentKey(localRequestId(group.id)));
  if (!raw) return null;
  const record: SubmittedTransfer = JSON.parse(raw);
  const member = record.member;
  if (
    !member ||
    !group.people.some((p) => p.id === member) ||
    !/^0x[0-9a-f]{64}$/i.test(record.hash)
  )
    throw Error(
      "Check the submitted transaction in your wallet before continuing.",
    );
  const value = units(record.amount, "USDC");
  if (value <= 0n) throw Error("Invalid pending amount");
  return { from: "me", to: member, units: value };
}
