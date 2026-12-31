import { NextRequest, NextResponse } from "next/server";
import { formatUnits, parseUnits } from "viem";
import { getSql } from "../../../../../lib/db";
import { getSessionAddress } from "../../../../../lib/session";
import {
  buildNetBalances,
  optimizeSettlements,
  type Obligation,
} from "../../../../../lib/settlement";
import { isUuid, safeServerMessage } from "../../../../../lib/validation";

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const wallet = await getSessionAddress();
  if (!wallet)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const { id } = await context.params;
    if (!isUuid(id)) {
      return NextResponse.json({ error: "Group not found" }, { status: 404 });
    }

    const sql = await getSql();

    const membership = await sql`
      SELECT 1 FROM sf_mainnet.group_members
      WHERE group_id = ${id} AND wallet_address = ${wallet}
      LIMIT 1
    `;
    if (!membership[0]) {
      return NextResponse.json({ error: "Group not found" }, { status: 404 });
    }

    const existing = await sql`
      SELECT id, status, created_at
      FROM sf_mainnet.settlement_rounds
      WHERE group_id = ${id} AND status = 'open'
      ORDER BY created_at DESC LIMIT 1
    `;

    if (existing[0]) {
      const transfers = await sql`
        SELECT id, round_id, from_wallet, to_wallet, amount_usdc::text,
               status, tx_hash
        FROM sf_mainnet.settlement_transfers
        WHERE round_id = ${existing[0].id}
        ORDER BY created_at
      `;
      return NextResponse.json({
        round: existing[0],
        transfers,
        reused: true,
      });
    }

    const pending = await sql`
      SELECT es.id AS split_id, es.wallet_address AS debtor,
             es.amount_usdc::text, e.paid_by AS creditor
      FROM sf_mainnet.expense_splits es
      JOIN sf_mainnet.expenses e ON e.id = es.expense_id
      WHERE e.group_id = ${id}
        AND es.status = 'pending'
        AND es.amount_usdc > 0
      ORDER BY es.created_at
    `;

    if (!pending.length) {
      return NextResponse.json(
        { error: "This group is already settled" },
        { status: 400 },
      );
    }

    const obligations: Obligation[] = pending.map((row) => ({
      debtor: String(row.debtor),
      creditor: String(row.creditor),
      units: parseUnits(String(row.amount_usdc), 6),
    }));

    const balances = buildNetBalances(obligations);
    const optimized = optimizeSettlements(balances);

    if (!optimized.length) {
      await sql`
        UPDATE sf_mainnet.expense_splits
        SET status = 'paid'
        WHERE id = ANY(${pending.map((row) => String(row.split_id))}::uuid[]) AND status='pending'
      `;

      return NextResponse.json({
        completed: true,
        transfers: [],
        originalPaymentCount: pending.length,
        optimizedPaymentCount: 0,
        transactionsSaved: pending.length,
      });
    }

    // Keep transfer IDs stable once a plan is open. An interrupted write
    // must never publish a partial list of obligations.
    const roundId = crypto.randomUUID();
    const [[round], , ...rows] = await sql.transaction([
      sql`INSERT INTO sf_mainnet.settlement_rounds (id,group_id,created_by)
          VALUES (${roundId},${id},${wallet})
          RETURNING id, group_id, status, created_by, created_at`,
      sql`INSERT INTO sf_mainnet.settlement_round_splits (round_id,split_id)
          SELECT ${roundId}, unnest(${pending.map((row) => String(row.split_id))}::uuid[])`,
      ...optimized.map(
        (t) => sql`
          INSERT INTO sf_mainnet.settlement_transfers
            (round_id, from_wallet, to_wallet, amount_usdc)
          VALUES (${roundId}, ${t.from}, ${t.to}, ${formatUnits(t.units, 6)})
          RETURNING id, round_id, from_wallet, to_wallet, amount_usdc::text,status,tx_hash`,
      ),
    ]);
    const transfers = rows.flat();
    return NextResponse.json(
      {
        round,
        transfers,
        originalPaymentCount: pending.length,
        optimizedPaymentCount: transfers.length,
        transactionsSaved: Math.max(0, pending.length - transfers.length),
      },
      { status: 201 },
    );
  } catch (error) {
    return NextResponse.json(
      { error: safeServerMessage(error, "Unable to create settlement plan") },
      { status: 500 },
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const wallet = await getSessionAddress();
  if (!wallet)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  if (!isUuid(id)) {
    return NextResponse.json({ error: "Group not found" }, { status: 404 });
  }

  const sql = await getSql();

  const membership = await sql`
    SELECT 1 FROM sf_mainnet.group_members
    WHERE group_id = ${id} AND wallet_address = ${wallet}
    LIMIT 1
  `;
  if (!membership[0]) {
    return NextResponse.json({ error: "Group not found" }, { status: 404 });
  }

  const rounds = await sql`
    SELECT id FROM sf_mainnet.settlement_rounds
    WHERE group_id = ${id} AND status = 'open'
    ORDER BY created_at DESC LIMIT 1
  `;
  if (!rounds[0]) {
    return NextResponse.json({ ok: true });
  }

  const removed = await sql`
    DELETE FROM sf_mainnet.settlement_rounds sr
    WHERE sr.id=${rounds[0].id} AND sr.status='open'
      AND NOT EXISTS (SELECT 1 FROM sf_mainnet.settlement_transfers st WHERE st.round_id=sr.id AND st.status='paid')
    RETURNING id
  `;
  if (!removed.length)
    return NextResponse.json(
      { error: "This plan has started. Finish the remaining payments." },
      { status: 409 },
    );
  return NextResponse.json({ ok: true });
}
