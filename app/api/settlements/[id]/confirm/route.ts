import { NextRequest, NextResponse } from "next/server";
import { getSql } from "../../../../../lib/db";
import { getSessionAddress } from "../../../../../lib/session";
import { verifyUsdcTransfer } from "../../../../../lib/verify-transfer";
import { isUuid, safeServerMessage } from "../../../../../lib/validation";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const wallet = await getSessionAddress();
  if (!wallet)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const { id } = await context.params;
    if (!isUuid(id)) {
      return NextResponse.json(
        { error: "Settlement transfer not found" },
        { status: 404 },
      );
    }
    const body = (await request.json()) as { txHash?: string };
    if (!body.txHash) {
      return NextResponse.json(
        { error: "Transaction hash is required" },
        { status: 400 },
      );
    }

    body.txHash = body.txHash.toLowerCase();
    const sql = await getSql();
    const rows = await sql`
      SELECT st.created_at, sr.status AS round_status, st.id, st.round_id, st.from_wallet, st.to_wallet,
             st.amount_usdc::text, st.status, st.tx_hash, sr.group_id
      FROM sf_mainnet.settlement_transfers st
      JOIN sf_mainnet.settlement_rounds sr ON sr.id = st.round_id
      WHERE st.id = ${id}
      LIMIT 1
    `;

    const transfer = rows[0];
    if (!transfer) {
      return NextResponse.json(
        { error: "Settlement transfer not found" },
        { status: 404 },
      );
    }
    if (String(transfer.from_wallet).toLowerCase() !== wallet) {
      return NextResponse.json(
        { error: "This transfer belongs to another wallet" },
        { status: 403 },
      );
    }

    if (transfer.round_status !== "open" && transfer.status !== "paid")
      return NextResponse.json(
        { error: "This plan has expired" },
        { status: 409 },
      );
    if (transfer.status === "paid")
      return NextResponse.json({ status: "paid", txHash: transfer.tx_hash });
    await verifyUsdcTransfer({
      txHash: body.txHash,
      createdAt: String(transfer.created_at),
      from: String(transfer.from_wallet),
      to: String(transfer.to_wallet),
      amount: String(transfer.amount_usdc),
    });

    const [, recorded, completed] = await sql.transaction([
      sql`SELECT id FROM sf_mainnet.settlement_rounds WHERE id=${transfer.round_id} FOR UPDATE`,
      sql`WITH recorded AS (
        INSERT INTO sf_mainnet.transactions
          (group_id,settlement_transfer_id,from_wallet,to_wallet,amount_usdc,tx_hash,status)
        SELECT sr.group_id,st.id,st.from_wallet,st.to_wallet,st.amount_usdc,${body.txHash},'confirmed'
        FROM sf_mainnet.settlement_transfers st JOIN sf_mainnet.settlement_rounds sr ON sr.id=st.round_id
        WHERE st.id=${id} AND st.status='pending' AND sr.status='open'
        ON CONFLICT DO NOTHING RETURNING settlement_transfer_id
      )
      UPDATE sf_mainnet.settlement_transfers SET status='paid',tx_hash=${body.txHash}
      WHERE id IN (SELECT settlement_transfer_id FROM recorded) RETURNING id`,
      sql`WITH finished AS (
        UPDATE sf_mainnet.settlement_rounds sr SET status='completed',completed_at=now()
        WHERE sr.id=${transfer.round_id} AND sr.status='open'
        AND NOT EXISTS (SELECT 1 FROM sf_mainnet.settlement_transfers t WHERE t.round_id=sr.id AND t.status='pending')
        RETURNING id
      )
      UPDATE sf_mainnet.expense_splits SET status='paid',settlement_round_id=${transfer.round_id}
      WHERE id IN (SELECT split_id FROM sf_mainnet.settlement_round_splits WHERE round_id IN (SELECT id FROM finished))
      RETURNING id`,
    ]);
    if (!recorded.length)
      return NextResponse.json(
        { error: "Plan changed or hash already used. Refresh the plan." },
        { status: 409 },
      );
    const roundStatus = completed.length ? "completed" : "open";
    const confirmedHash = body.txHash;
    return NextResponse.json({
      status: "paid",
      roundStatus,
      txHash: confirmedHash || null,
    });
  } catch (error) {
    return NextResponse.json(
      { error: safeServerMessage(error, "Unable to verify settlement") },
      { status: 400 },
    );
  }
}
