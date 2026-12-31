"use client";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../../lib/ledger";
import type { PaymentRequest } from "../../../lib/types";
import { Payment, Explorer } from "../../../components/Payment";
export default function Pay() {
  const { token } = useParams<{ token: string }>();
  const path = "payments/" + encodeURIComponent(token);
  const queryFn = () => api<{ payment: PaymentRequest }>(path);
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["request", token],
    queryFn,
    refetchInterval: 10000,
  });
  const p = data?.payment;
  return (
    <main className="standalone">
      <section className="panel stack">
        <a href="/" className="brand">
          <i />
          SplitFlow
        </a>
        {isLoading ? (
          <p>Loading request…</p>
        ) : error || !p ? (
          <p role="alert">{error?.message || "Request unavailable"}</p>
        ) : p.status === "paid" ? (
          <>
            <h2>Settled</h2>
            <p>{p.description}</p>
            {p.settled_tx_hash && <Explorer hash={p.settled_tx_hash} />}
          </>
        ) : p.locked_by_settlement ? (
          <p>
            This bill is included in a group settlement. Open the shared group
            for the updated amount.
          </p>
        ) : (
          <Payment
            key={token}
            requestId={token}
            from={p.debtor}
            to={p.recipient}
            amount={p.amount_usdc}
            label={p.group_name + " · " + p.description}
            check={async () => {
              const { payment: q } = await queryFn();
              if (
                q.status !== "pending" ||
                q.locked_by_settlement ||
                q.recipient !== p.recipient ||
                q.amount_usdc !== p.amount_usdc ||
                q.debtor !== p.debtor
              )
                throw Error("This request changed. Refresh before continuing.");
            }}
            complete={async (txHash) => {
              await api(path + "/confirm", { txHash });
              await refetch();
            }}
          />
        )}
        <a className="text" href="/">
          Back to SplitFlow
        </a>
      </section>
    </main>
  );
}
