import { buildNetBalances, optimizeSettlements } from "./settlement";
import type { GroupDetail } from "./types";
export type Currency = "INR" | "USD" | "USDC";
export type Person = { id: string; name: string };
export type Share = {
  id: string;
  amount: string;
  paid?: boolean;
  token?: string;
};
export type Bill = {
  id: string;
  title: string;
  date: string;
  payer: string;
  total: string;
  shares: Share[];
  custom?: boolean;
  creator?: string;
};
export type Payment = {
  id: string;
  date: string;
  from: string;
  to: string;
  amount: string;
  hash?: string;
};
export type Book = {
  id: string;
  name: string;
  currency: Currency;
  people: Person[];
  bills: Bill[];
  payments: Payment[];
  cloud?: GroupDetail;
};
export type Move = {
  from: string;
  to: string;
  units: bigint;
  transferId?: string;
};
export const localKey = "splitflow:daily:1";
export const digits = (c: Currency) => (c === "USDC" ? 6 : 2);
export function units(value: string, c: Currency) {
  const [whole, frac = ""] = value.split(".");
  if (!/^\d{1,14}(\.\d+)?$/.test(value) || frac.length > digits(c))
    throw Error(
      "Enter a valid " +
        c +
        " amount with up to " +
        digits(c) +
        " decimal places.",
    );
  return BigInt(whole + frac.padEnd(digits(c), "0"));
}
export function decimal(n: bigint, c: Currency) {
  const d = digits(c),
    raw = (n < 0n ? -n : n).toString().padStart(d + 1, "0");
  return (
    (n < 0n ? "-" : "") +
    raw.slice(0, -d) +
    "." +
    raw.slice(-d).replace(/0+$/, "").padEnd(2, "0")
  );
}
export function money(n: bigint, c: Currency, signed = false) {
  const [w, f] = decimal(n < 0n ? -n : n, c).split(".");
  return (
    (n < 0n ? "−" : signed && n > 0n ? "+" : "") +
    (c === "INR" ? "₹" : "$") +
    BigInt(w).toLocaleString(c === "INR" ? "en-IN" : "en-US") +
    "." +
    f
  );
}
export function split(
  total: bigint,
  people: Person[],
  c: Currency,
  excluded: string[] = [],
  custom?: Record<string, string>,
) {
  const active = people.filter((p) => !excluded.includes(p.id));
  if (!active.length) throw Error("Select someone to split with.");
  const count = BigInt(active.length);
  let index = 0n;
  return people.map((p) => ({
    id: p.id,
    amount: decimal(
      excluded.includes(p.id)
        ? 0n
        : custom
          ? units(custom[p.id] || "0", c)
          : total / count + (index++ < total % count ? 1n : 0n),
      c,
    ),
  }));
}
export function impact(b: Bill, me: string, c: Currency) {
  return (
    (b.payer === me ? units(b.total, c) : 0n) -
    units(b.shares.find((s) => s.id === me)?.amount || "0", c)
  );
}
export function activePlan(g: Book) {
  return g.cloud?.settlementRounds.find((r) => r.status === "open");
}
export function moves(g: Book): Move[] {
  const plan = activePlan(g);
  if (plan && g.cloud)
    return g.cloud.settlementTransfers
      .filter((t) => t.round_id === plan.id && t.status === "pending")
      .map((t) => ({
        from: t.from_wallet,
        to: t.to_wallet,
        units: units(t.amount_usdc, g.currency),
        transferId: t.id,
      }));
  const debts = g.bills.flatMap((b) =>
    b.shares
      .filter((s) => !s.paid && s.id !== b.payer)
      .map((s) => ({
        debtor: s.id,
        creditor: b.payer,
        units: units(s.amount, g.currency),
      })),
  );
  const applied = g.cloud
    ? []
    : g.payments.map((p) => ({ ...p, units: units(p.amount, g.currency) }));
  return optimizeSettlements(buildNetBalances(debts, applied));
}
export function totals(books: Book[], me: string) {
  let owed = 0n,
    owe = 0n;
  for (const g of books)
    for (const t of moves(g)) {
      if (t.from === me) owe += t.units;
      if (t.to === me) owed += t.units;
    }
  return { owed, owe, net: owed - owe };
}
export const short = (id: string) => id.slice(0, 6) + "…" + id.slice(-4);
export function fromShared(d: GroupDetail): Book {
  return {
    id: d.group.id,
    name: d.group.name,
    currency: "USDC",
    cloud: d,
    people: d.members.map((m) => ({
      id: m.wallet_address,
      name: m.display_name || short(m.wallet_address),
    })),
    bills: d.expenses.map((b) => ({
      id: b.id,
      title: b.description,
      date: b.created_at,
      total: b.amount_usdc,
      payer: b.paid_by,
      creator: b.created_by,
      custom: b.split_type === "custom",
      shares: d.splits
        .filter((s) => s.expense_id === b.id)
        .map((s) => ({
          id: s.wallet_address,
          amount: s.amount_usdc,
          paid: s.status === "paid",
          token: s.payment_token,
        })),
    })),
    payments: d.transactions
      .filter((t) => t.status === "confirmed")
      .map((t) => ({
        id: t.id,
        date: t.created_at,
        amount: t.amount_usdc,
        from: t.from_wallet,
        to: t.to_wallet,
        hash: t.tx_hash,
      })),
  };
}
export function samples(now: number): Book[] {
  const make = (
    name: string,
    names: string[],
    entries: [string, string, number, number][],
  ): Book => {
    const people = ["You", ...names].map((name, i) => ({
      id: i ? name.toLowerCase() : "me",
      name,
    }));
    return {
      name,
      id: name,
      currency: "USDC",
      people,
      payments: [],
      bills: entries.map(([title, total, payer, h]) => ({
        title,
        total,
        id: title,
        payer: people[payer].id,
        date: new Date(now - h * 3600000).toISOString(),
        shares: split(units(total, "USDC"), people, "USDC"),
      })),
    };
  };
  return [
    make(
      "Goa trip",
      ["Aisha", "Dev", "Sam"],
      [
        ["Beachside dinner", "96", 0, 1],
        ["Airport taxi", "38", 1, 23],
        ["Villa booking", "240", 0, 116],
      ],
    ),
    make(
      "Flatmates",
      ["Arjun", "Maya"],
      [
        ["Groceries", "84", 2, 3],
        ["Wi-Fi bill", "30", 1, 45],
        ["Electricity", "48", 1, 120],
      ],
    ),
    make(
      "Weekend crew",
      ["Neha", "Ravi", "Kabir"],
      [
        ["Movie tickets", "48", 0, 26],
        ["Coffee & snacks", "24", 2, 75],
      ],
    ),
    make(
      "Office lunch",
      ["Rohan", "Jo", "Ali"],
      [
        ["Team lunch", "60", 1, 54],
        ["Pizza Friday", "60", 2, 132],
        ["Lunch buffet", "120", 3, 168],
        ["Team brunch", "80", 0, 194],
      ],
    ),
  ];
}
export async function api<T = unknown>(
  path: string,
  body?: unknown,
  method = body ? "POST" : "GET",
): Promise<T> {
  const res = await fetch("/api/" + path, {
    method,
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data)
    throw Error(data?.error || "Could not reach SplitFlow. Please try again.");
  return data;
}
export function download(g: Book) {
  const rows = [
    [
      "Date",
      "Description",
      "Payer",
      "Total",
      "Currency",
      ...g.people.map((p) => p.name + " share"),
    ],
    ...g.bills.map((b) => [
      b.date,
      b.title,
      g.people.find((p) => p.id === b.payer)?.name || b.payer,
      b.total,
      g.currency,
      ...g.people.map(
        (p) => b.shares.find((s) => s.id === p.id)?.amount || "0",
      ),
    ]),
    [],
    ["Recorded", "From", "To", "Amount", "Currency", "Transaction"],
    ...g.payments.map((p) => [
      p.date,
      p.from,
      p.to,
      p.amount,
      g.currency,
      p.hash || "Manual",
    ]),
  ];
  const csv = rows
    .map((r) =>
      r
        .map(
          (v) =>
            '"' +
            (/^[\s=+@-]/.test(v) ? "'" : "") +
            v.replaceAll('"', '""') +
            '"',
        )
        .join(","),
    )
    .join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(["\uFEFF" + csv], { type: "text/csv" }),
  );
  a.download = g.name + " - SplitFlow.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
