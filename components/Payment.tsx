"use client";
import { useState, useEffect } from "react";
import { useAccount, useConnect, useDisconnect, useReadContract } from "wagmi";
import { Wallet, ExternalLink, ArrowUpRight } from "lucide-react";
import { isAddress, zeroAddress } from "viem";
import { ARC_EXPLORER, ARC_CHAIN_ID, USDC_ADDRESS, usdcAbi } from "../lib/arc";
import { api, decimal, short, units } from "../lib/ledger";
import { metaMaskDappUrl, isMobileBrowser } from "../lib/mobile-wallet";
import { paymentKey, type SubmittedTransfer } from "../lib/pending";
import { verifyUsdcTransfer } from "../lib/verify-transfer";

export function WalletControl() {
  const { address } = useAccount(),
    { connectors, connectAsync, isPending } = useConnect(),
    { disconnect } = useDisconnect();
  const [error, set] = useState("");
  if (address)
    return (
      <div className="line">
        <span>{short(address)}</span>
        <button
          type="button"
          className="text"
          onClick={() => {
            disconnect();
            void api("auth/logout", {}).catch(() =>
              set("Could not end the server session."),
            );
          }}
        >
          Disconnect
        </button>
      </div>
    );
  return (
    <>
      {connectors.map((c) => (
        <button
          className="primary"
          type="button"
          key={c.uid}
          disabled={isPending}
          onClick={async () => {
            try {
              set("");
              await connectAsync({ connector: c });
            } catch {
              set(
                "Connection cancelled or unavailable. Check your wallet and retry.",
              );
            }
          }}
        >
          <Wallet />
          {isPending ? "Connecting…" : "Connect " + c.name}
        </button>
      ))}
      {!connectors.length && (
        <>
          <p>
            Open SplitFlow in a wallet browser or install a browser wallet to
            connect.
          </p>
          <a
            className="secondary"
            href={
              isMobileBrowser()
                ? metaMaskDappUrl()
                : "https://metamask.io/download/"
            }
            target="_blank"
            rel="noreferrer"
          >
            Open MetaMask <ExternalLink />
          </a>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
export function Explorer({ hash }: { hash: string }) {
  return (
    <a
      className="text"
      target="_blank"
      rel="noreferrer"
      href={ARC_EXPLORER + "/tx/" + hash}
    >
      View transaction <ArrowUpRight />
    </a>
  );
}

export function Payment({
  requestId,
  member,
  from,
  to,
  amount,
  label,
  check,
  complete,
  onBusy,
}: {
  onBusy?: (busy: boolean) => void;
  requestId: string;
  member?: string;
  from?: string;
  to?: string;
  amount: string;
  label: string;
  check: () => Promise<void>;
  complete: (hash: string) => Promise<void>;
}) {
  const { address, connector } = useAccount();
  const [input, setInput] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [confirmed, setConfirmed] = useState(false);
  const [pending, setPending] = useState<SubmittedTransfer | null>(null);
  const key = paymentKey(requestId);
  useEffect(() => {
    setPending(null);
    setConfirmed(false);
    try {
      const raw = localStorage.getItem(key);
      if (raw) setPending(JSON.parse(raw));
    } catch {
      setError("Check browser storage and wallet history before proceeding.");
    }
  }, [key]);
  const balance = useReadContract({
    address: USDC_ADDRESS,
    abi: usdcAbi,
    functionName: "balanceOf",
    chainId: ARC_CHAIN_ID,
    args: address ? [address] : undefined,
    query: { enabled: !!address, refetchInterval: 15000 },
  });
  const recipient = pending?.to || to || input.trim(),
    sender = from || address;
  const total = units(amount, "USDC");
  const invalid =
    !isAddress(recipient) ||
    recipient.toLowerCase() === zeroAddress ||
    recipient.toLowerCase() === sender?.toLowerCase();
  const wrong = !!from && address?.toLowerCase() !== from.toLowerCase();
  const low = balance.data !== undefined && balance.data <= total;
  async function pay() {
    if (!navigator.locks) return execute();
    await navigator.locks.request(key, { ifAvailable: true }, async (lock) => {
      if (!lock) {
        setError("This payment is already open in another tab.");
        return;
      }
      await execute();
    });
  }
  async function execute() {
    if (busy) return;
    setBusy(true);
    onBusy?.(true);
    setError("");
    let record = pending;
    try {
      if (!record) {
        if (
          !address ||
          !sender ||
          !connector ||
          wrong ||
          invalid ||
          !confirmed ||
          low ||
          total <= 0n
        )
          throw Error("Check your wallet and payment details.");
        const { sendUsdcWithCircle, extractTxHash } =
          await import("../lib/circle");
        await check();
        if (localStorage.getItem(key))
          throw Error(
            "An earlier transfer needs verification. Reopen this payment.",
          );
        localStorage.setItem(key + ":probe", "1");
        localStorage.removeItem(key + ":probe");
        const date = new Date().toISOString();
        const result = await sendUsdcWithCircle(
          connector,
          sender,
          recipient,
          decimal(total, "USDC"),
        );
        const hash = extractTxHash(result);
        if (!hash)
          throw Error(
            "No hash returned. Check wallet history before retrying.",
          );
        record = { hash, to: recipient, from: sender, date, member, amount };
        setPending(record);
        localStorage.setItem(key, JSON.stringify(record));
      }
      if (!from && (member !== record.member || record.amount !== amount))
        throw Error("Reopen Settle up to verify the original payment.");
      if (!from)
        await verifyUsdcTransfer({
          txHash: record.hash,
          from: record.from,
          to: record.to,
          amount: record.amount,
          createdAt: record.date,
        });
      await complete(record.hash);
      localStorage.removeItem(key);
    } catch (e) {
      setError(
        record
          ? "Transfer submitted. Check its status and retry verification without sending again. " +
              (e instanceof Error ? e.message : "")
          : e instanceof Error
            ? e.message
            : "Check wallet activity before trying again.",
      );
    } finally {
      setBusy(false);
      onBusy?.(false);
    }
  }
  return (
    <div className="stack">
      <strong>{label}</strong>
      <h2>{decimal(total, "USDC")} USDC</h2>
      <small>Arc Mainnet · Real funds · Network fees apply</small>
      {pending ? (
        <>
          <p>Transaction submitted</p>
          <code>{pending.to}</code>
          <Explorer hash={pending.hash} />
          <button className="primary" disabled={busy} onClick={pay}>
            {busy ? "Checking…" : "Retry verification"}
          </button>
        </>
      ) : (
        <>
          {from && (
            <label>
              From<code>{from}</code>
            </label>
          )}
          {to ? (
            <label>
              Recipient<code>{to}</code>
            </label>
          ) : (
            <label>
              Recipient’s Arc wallet
              <input
                disabled={busy}
                value={input}
                placeholder="0x…"
                onChange={(e) => {
                  setInput(e.target.value);
                  setConfirmed(false);
                }}
              />
            </label>
          )}
          {!busy && <WalletControl />}
          {address &&
            (wrong ? (
              <p role="alert">Switch to the requested sender wallet.</p>
            ) : (
              <>
                <small>
                  Wallet balance ·{" "}
                  {balance.data !== undefined
                    ? decimal(balance.data, "USDC") + " USDC"
                    : balance.isError
                      ? "Unavailable"
                      : "Checking…"}
                </small>
                {low && (
                  <p role="alert">Allow enough USDC for the payment and gas.</p>
                )}
                {invalid && recipient && (
                  <p role="alert">Enter a valid address other than your own.</p>
                )}
                {!to && recipient && !invalid && <code>{recipient}</code>}
                <label className="tick">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    disabled={invalid || busy}
                    onChange={(e) => setConfirmed(e.target.checked)}
                  />
                  I checked the address and amount. This transfer is
                  irreversible.
                </label>
                <button
                  className="primary"
                  disabled={
                    busy ||
                    invalid ||
                    !confirmed ||
                    low ||
                    balance.data === undefined
                  }
                  onClick={pay}
                >
                  {busy
                    ? "Waiting for confirmation…"
                    : "Send " + decimal(total, "USDC") + " USDC"}
                </button>
              </>
            ))}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
