# SplitFlow

Split shared expenses, check balances and settle with friends. A wallet is optional for everyday bookkeeping.

## Choose a workspace

- **Demo** opens on first visit. Try a split or payment record using temporary sample groups. Demo groups cannot send funds.
- **On device** starts with **New group**. Enter names and choose INR, USD or USDC. Select who paid and who participated, divide a bill equally or enter exact amounts, edit mistakes and track full or partial repayments. Use **Manage group** to add members, share balances or export CSV. Records live in this browser’s local storage. Clearing site data removes those records. A separate wallet browser has separate storage.
- **Shared** opens from **Connect wallet** after signing in. Shared groups use member wallet addresses, server storage and USDC. Send a payment link from an expense or create a group settlement plan. Share links privately because anyone with a link can see the request details. Individual links pause while a plan is open. A started plan keeps its transfer IDs and shows only remaining transfers.

Each group uses one currency. Overview totals are calculated separately for each currency. No exchange rates are applied. Equal splits allocate any last paise, cents or micro-USDC in member order. Group balances use net positions, so someone may settle with a different member from the original payer.

## Payments

**Record payment** logs an external payment. It never initiates a UPI or bank transfer.

**Pay full balance on Arc** and shared payment requests use real USDC. Review the recipient’s full address, amount and network before approving in your wallet. Leave USDC for gas. If confirmation is interrupted, check wallet history and the explorer before retrying. When a hash is available the app saves it in this browser for verification retries.

- [Arc Mainnet](https://docs.arc.io/arc/references/rpc-endpoints) uses chain ID 5042 and https://rpc.mainnet.arc.io.
- [USDC](https://docs.arc.io/arc/references/contract-addresses) uses the six-decimal ERC-20 interface at `0x3600000000000000000000000000000000000000`. Native USDC uses 18 decimals.
- Circle App Kit sends wallet-to-wallet. No application contract deployment is needed. The Solidity file is an experimental reference.
- The client checks local receipts. The server checks shared receipts against sender, recipient, amount, network, status and request time. The shared database enforces unique transaction hashes.
- Mainnet uses its own session cookie, local storage keys and PostgreSQL schema, `sf_mainnet`. Legacy testnet requests, groups and signed sessions are intentionally excluded. Existing testnet data stays untouched.

## Run locally

Use Node.js 22 or newer.

```sh
npm ci
npm run dev
```

Open http://localhost:3000. For shared groups and payment links, set a Neon Postgres connection in `DATABASE_URL` in `.env.local` or your hosting environment. The database role must be able to create the schema and tables. The app initializes them through `lib/db.ts`. Store credentials only on the server.

## Before releasing

```sh
npm run typecheck
npm test
npm run build
```

Check `/api/health` on the target deployment. It reports database access, the Arc chain ID and USDC decimals separately and returns 503 if any check fails. Local expense tracking works independently. Use separate databases for previews and production. Verify the shared payment lifecycle in a controlled environment before accepting real payments. Automated tests do not transfer funds or constitute a security audit.
