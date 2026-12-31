import test from "node:test";
import assert from "node:assert/strict";
import {
  decimal,
  units,
  samples,
  split,
  moves,
  totals,
  money,
  impact,
} from "../lib/ledger";
import {
  ARC_CHAIN_ID,
  ARC_CHAIN_HEX,
  USDC_ADDRESS,
  arcMainnet,
} from "../lib/arc";
import { ensureArcMainnet } from "../lib/wallet-network";
const people = samples(0)[1].people;
test("INR and USDC reject fractional overflow and exponents", () => {
  assert.throws(() => units("1.005", "INR"));
  assert.throws(() => units("0.0000001", "USDC"));
  assert.throws(() => units("1e3", "USD"));
  assert.equal(
    decimal(units("99999999999999.000001", "USDC"), "USDC"),
    "99999999999999.000001",
  );
  assert.equal(money(-100020n, "INR"), "−₹1,000.20");
});
test("even splits allocate all remaining paise, including participant exclusions", () => {
  assert.deepEqual(
    split(100n, people, "INR").map((s) => s.amount),
    ["0.34", "0.33", "0.33"],
  );
  assert.deepEqual(
    split(101n, people, "INR", ["me"]).map((s) => s.amount),
    ["0.00", "0.51", "0.50"],
  );
  assert.throws(() =>
    split(
      100n,
      people,
      "INR",
      people.map((p) => p.id),
    ),
  );
});
test("net transfers match bills and disappear once recorded", () => {
  for (const g of samples(Date.now())) {
    const expected = g.bills.reduce(
      (n, b) => n + impact(b, "me", g.currency),
      0n,
    );
    assert.equal(totals([g], "me").net, expected);
    const t = moves(g)[0];
    if (!t) continue;
    g.payments.push({
      id: "1",
      date: "",
      from: t.from,
      to: t.to,
      amount: "0.01",
    });
    assert.equal(
      totals([g], t.from).owe + 10000n,
      -g.bills.reduce((n, b) => n + impact(b, t.from, g.currency), 0n),
    );
    g.payments.push(
      ...moves(g).map((r) => ({
        id: "2",
        date: "",
        from: r.from,
        to: r.to,
        amount: decimal(r.units, g.currency),
      })),
    );
    assert.deepEqual(moves(g), []);
  }
});
test("mainnet uses chain 5042 and switches off testnet before sending", async () => {
  assert.equal(ARC_CHAIN_ID, 5042);
  assert.equal(ARC_CHAIN_HEX, "0x13b2");
  assert.equal(
    arcMainnet.rpcUrls.default.http[0],
    "https://rpc.mainnet.arc.io",
  );
  assert.equal(USDC_ADDRESS, "0x3600000000000000000000000000000000000000");
  let selected = "0x4cef52";
  await ensureArcMainnet({
    request: async ({ method, params }) => {
      if (method === "eth_chainId") return selected;
      assert.equal(method, "wallet_switchEthereumChain");
      assert.deepEqual(params, [{ chainId: "0x13b2" }]);
      selected = ARC_CHAIN_HEX;
    },
  });
  assert.equal(selected, ARC_CHAIN_HEX);
  await assert.rejects(
    ensureArcMainnet({
      request: async ({ method }) => {
        if (method === "eth_chainId") return "0x1";
        throw { code: 4001 };
      },
    }),
  );
});

import { localRequestId, outstandingMove, paymentKey } from "../lib/pending";
test("pending USDC is recoverable after other payments and a change of expenses", () => {
  const g = samples(Date.now())[0];
  const key = paymentKey(localRequestId(g.id));
  const storage = {
    getItem: (k: string) =>
      k === key
        ? JSON.stringify({
            amount: "1.000009",
            member: g.people[1].id,
            hash: "0x" + "a".repeat(64),
          })
        : null,
  };
  const original = outstandingMove(g, storage);
  assert.equal(original?.units, 1000009n);
  g.bills = [];
  g.payments.push({
    id: "manual",
    from: "me",
    to: g.people[2].id,
    date: "",
    amount: "10.00",
  });
  assert.deepEqual(outstandingMove(g, storage), original);
  assert.equal(outstandingMove({ ...g, id: "other" }, storage), null);
});
