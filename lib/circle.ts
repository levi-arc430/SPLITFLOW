"use client";

import { AppKit } from "@circle-fin/app-kit";
import {
  createViemAdapterFromProvider,
  type CreateViemAdapterFromProviderParams,
} from "@circle-fin/adapter-viem-v2";
import type { Connector } from "wagmi";
import { ensureArcMainnet, type BrowserProvider } from "./wallet-network";

const kit = new AppKit();

export type CircleSendResult = {
  txHash?: `0x${string}`;
  explorerUrl?: string;
  [key: string]: unknown;
};

export async function sendUsdcWithCircle(
  connector: Connector,
  sender: string,
  recipient: string,
  amount: string,
): Promise<CircleSendResult> {
  const provider =
    (await connector.getProvider()) as CreateViemAdapterFromProviderParams["provider"];

  await ensureArcMainnet(provider as unknown as BrowserProvider);

  const accounts = (await (provider as unknown as BrowserProvider).request({
    method: "eth_accounts",
  })) as string[];
  if (accounts[0]?.toLowerCase() !== sender.toLowerCase())
    throw Error("Wallet changed. Reconnect the original account.");
  const adapter = await createViemAdapterFromProvider({ provider });
  const result = await kit.send({
    from: { adapter, chain: "Arc" },
    to: recipient,
    amount,
    token: "USDC",
  });

  return result as unknown as CircleSendResult;
}

export function extractTxHash(value: unknown): `0x${string}` | null {
  if (typeof value === "string") {
    const match = value.match(/0x[a-fA-F0-9]{64}/);
    return match ? (match[0] as `0x${string}`) : null;
  }

  if (!value || typeof value !== "object") return null;
  const obj = value as Record<string, unknown>;

  for (const key of ["txHash", "transactionHash", "hash"]) {
    const candidate = extractTxHash(obj[key]);
    if (candidate) return candidate;
  }

  for (const child of Object.values(obj)) {
    if (Array.isArray(child)) {
      for (const item of child) {
        const found = extractTxHash(item);
        if (found) return found;
      }
    } else if (child && typeof child === "object") {
      const found = extractTxHash(child);
      if (found) return found;
    }
  }

  return null;
}
