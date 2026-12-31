import { NextRequest, NextResponse } from "next/server";
import { getSql } from "../../../../../lib/db";
import { verifyUsdcTransfer } from "../../../../../lib/verify-transfer";
import { isUuid, safeServerMessage } from "../../../../../lib/validation";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await context.params;
    if (!isUuid(token)) {
      return NextResponse.json(
        { error: "Payment request not found" },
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
      SELECT es.created_at, es.id AS split_id, es.payment_token, es.wallet_address AS debtor,
             es.amount_usdc::text, es.status, es.settled_tx_hash, e.id AS expense_id,
             e.group_id, e.paid_by AS recipient,
             EXISTS (
               SELECT 1
               FROM sf_mainnet.settlement_round_splits srs
               JOIN sf_mainnet.settlement_rounds sr ON sr.id = srs.round_id
               WHERE srs.split_id = es.id AND sr.status = 'open'
             ) AS locked_by_settlement
      FROM sf_mainnet.expense_splits es
      JOIN sf_mainnet.expenses e ON e.id = es.expense_id
      WHERE es.payment_token = ${token}
      LIMIT 1
    `;

    const payment = rows[0];
    if (!payment) {
      return NextResponse.json(
        { error: "Payment request not found" },
        { status: 404 },
      );
    }

    if (payment.status === "paid") {
      return NextResponse.json({
        status: "paid",
        txHash: payment.settled_tx_hash || null,
      });
    }

    if (payment.locked_by_settlement) {
      return NextResponse.json(
        { error: "This request is part of an active Smart Settlement plan" },
        { status: 409 },
      );
    }

    await verifyUsdcTransfer({
      txHash: body.txHash,
      createdAt: String(payment.created_at),
      from: String(payment.debtor),
      to: String(payment.recipient),
      amount: String(payment.amount_usdc),
    });

    const result = await sql`
      WITH recorded AS (
        INSERT INTO sf_mainnet.transactions (
          group_id,expense_id,payment_token,from_wallet,to_wallet,amount_usdc,tx_hash,status
        )
        SELECT ${payment.group_id},${payment.expense_id},es.payment_token,
          es.wallet_address,${payment.recipient},es.amount_usdc,${body.txHash},'confirmed'
        FROM sf_mainnet.expense_splits es WHERE es.id=${payment.split_id}
        AND es.status='pending' AND NOT EXISTS (
          SELECT 1 FROM sf_mainnet.settlement_round_splits srs
          JOIN sf_mainnet.settlement_rounds sr ON sr.id=srs.round_id
          WHERE srs.split_id=es.id AND sr.status='open'
        )
        ON CONFLICT DO NOTHING RETURNING payment_token
      )
      UPDATE sf_mainnet.expense_splits SET status='paid',settled_tx_hash=${body.txHash}
      WHERE payment_token IN (SELECT payment_token FROM recorded)
      RETURNING id
    `;
    if (!result.length)
      return NextResponse.json(
        {
          error:
            "Request changed or hash already used. Refresh the payment status.",
        },
        { status: 409 },
      );
    return NextResponse.json({ status: "paid", txHash: body.txHash });
  } catch (error) {
    return NextResponse.json(
      { error: safeServerMessage(error, "Unable to verify payment") },
      { status: 400 },
    );
  }
}
