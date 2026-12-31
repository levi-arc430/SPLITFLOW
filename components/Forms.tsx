import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type FormEvent,
} from "react";
import { X, Plus } from "lucide-react";
import { isAddress, zeroAddress } from "viem";
import {
  type Book,
  type Person,
  type Currency,
  type Bill,
  units,
  money,
  split,
  decimal,
  activePlan,
} from "../lib/ledger";
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      aria-labelledby="dialogTitle"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <section className="stack">
        <div className="line">
          <h2 id="dialogTitle">{title}</h2>
          <button aria-label="Close" className="icon" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </section>
    </dialog>
  );
}
export function PeopleForm({
  group,
  shared,
  save,
  me,
  busy,
}: {
  group?: Book;
  shared: boolean;
  save: (name: string, currency: Currency, members: Person[]) => Promise<void>;
  me: string;
  busy: boolean;
}) {
  const [people, set] = useState([{ name: "", id: "" }]),
    [name, title] = useState(""),
    [c, currency] = useState<Currency>(
      group?.currency || (shared ? "USDC" : "INR"),
    ),
    [err, error] = useState("");
  function edit(i: number, v: Partial<Person>) {
    set(people.map((p, j) => (i === j ? { ...p, ...v } : p)));
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    error("");
    try {
      const known = group?.people || [{ name: "You", id: me }];
      const ids = new Set(known.map((p) => p.id)),
        names = new Set(known.map((p) => p.name.toLowerCase()));
      if (!group && !name.trim()) throw Error("Enter a group name.");
      const members = people.map((p) => {
        const n = p.name.trim();
        if (!n || names.has(n.toLowerCase()) || n.toLowerCase() === "you")
          throw Error("Give each person a different name.");
        names.add(n.toLowerCase());
        const id = shared ? p.id.trim().toLowerCase() : crypto.randomUUID();
        if (
          shared &&
          (!isAddress(p.id.trim()) || id === zeroAddress || ids.has(id))
        )
          throw Error("Use a different, valid wallet for each member.");
        ids.add(id);
        return { id, name: n };
      });
      await save(name.trim(), c, members);
    } catch (e) {
      error((e as Error).message);
    }
  }
  return (
    <form onSubmit={submit} className="stack">
      {!group && (
        <>
          <label>
            Group name
            <input
              placeholder="e.g. Apartment 302"
              value={name}
              required
              maxLength={80}
              onChange={(e) => title(e.target.value)}
            />
          </label>
          {!shared && (
            <label>
              Currency
              <select
                value={c}
                onChange={(e) => currency(e.target.value as Currency)}
              >
                <option value="INR">INR · Indian rupee</option>
                <option value="USD">USD · US dollar</option>
                <option value="USDC">USDC · Arc Mainnet</option>
              </select>
            </label>
          )}
          <small>
            {shared
              ? "Shared on Arc Mainnet. Members can access this group with their wallets."
              : "Saved in this browser. You can share a summary or export a CSV."}
          </small>
          <strong>Members</strong>
          <span>You · Group owner</span>
        </>
      )}
      {people.map((p, i) => (
        <div key={i} className="fields">
          <div className="line">
            <input
              aria-label={"Member " + (i + 1)}
              placeholder="Member name"
              required
              maxLength={40}
              value={p.name}
              onChange={(e) => edit(i, { name: e.target.value })}
            />
            {i > 0 && (
              <button
                className="icon"
                aria-label="Remove member"
                type="button"
                onClick={() => set(people.filter((_, j) => i !== j))}
              >
                <X />
              </button>
            )}
          </div>
          {shared && (
            <input
              aria-label="Arc wallet"
              required
              value={p.id}
              placeholder="Arc wallet · 0x…"
              onChange={(e) => edit(i, { id: e.target.value })}
            />
          )}
        </div>
      ))}
      {!group && people.length < 49 && (
        <button
          className="text"
          type="button"
          onClick={() => set([...people, { id: "", name: "" }])}
        >
          <Plus />
          Add another person
        </button>
      )}
      {err && <p role="alert">{err}</p>}
      <button className="primary" disabled={busy}>
        {group ? "Add member" : "Create group"}
      </button>
    </form>
  );
}
export function ExpenseForm({
  books,
  initial,
  original,
  me,
  save,
  busy,
  newGroup,
}: {
  books: Book[];
  initial: Book;
  original?: Bill;
  me: string;
  busy: boolean;
  save: (g: Book, b: Bill) => Promise<void>;
  newGroup: () => void;
}) {
  const [id, choose] = useState(initial.id),
    [title, name] = useState(original?.title || ""),
    [amount, set] = useState(original?.total || ""),
    [payer, paid] = useState(original?.payer || me);
  const [custom, toggle] = useState(!!original?.custom),
    [shares, change] = useState<Record<string, string>>(
      Object.fromEntries(original?.shares.map((s) => [s.id, s.amount]) || []),
    );
  const [except, exclude] = useState(
    original
      ? initial.people
          .filter(
            (p) =>
              !original.shares.some(
                (s) => s.id === p.id && units(s.amount, initial.currency) > 0n,
              ),
          )
          .map((p) => p.id)
      : [],
  );
  const [err, error] = useState("");
  const g = books.find((x) => x.id === id) || initial,
    c = g.currency;
  function compute() {
    const total = units(amount || "0", c),
      rows = split(total, g.people, c, except, custom ? shares : undefined);
    return {
      total,
      rows,
      diff: total - rows.reduce((n, s) => n + units(s.amount, c), 0n),
    };
  }
  let summary: ReturnType<typeof compute> | undefined;
  try {
    summary = compute();
  } catch {}
  async function submit(e: FormEvent) {
    e.preventDefault();
    error("");
    try {
      const { total, rows, diff } = compute();
      if (!title.trim() || total <= 0n)
        throw Error("Enter a description and positive amount.");
      if (diff !== 0n) throw Error("The shares must add up to the total.");
      await save(g, {
        id: original?.id || crypto.randomUUID(),
        title: title.trim(),
        total: decimal(total, c),
        payer,
        shares: rows,
        custom,
        date: original?.date || new Date().toISOString(),
      });
    } catch (e) {
      error((e as Error).message);
    }
  }
  return (
    <form className="stack" onSubmit={submit}>
      {!original && (
        <label>
          Group
          <select
            value={id}
            onChange={(e) => {
              if (e.target.value === "new") return newGroup();
              choose(e.target.value);
              paid(me);
              exclude([]);
              change({});
              toggle(false);
            }}
          >
            {books.map((x) => (
              <option value={x.id} key={x.id}>
                {x.name} · {x.currency}
              </option>
            ))}
            <option value="new">+ New group</option>
          </select>
        </label>
      )}
      {activePlan(g) ? (
        <p>
          Complete or cancel this group’s settlement plan before adding
          expenses.
        </p>
      ) : (
        <>
          <label>
            Description
            <input
              required
              maxLength={120}
              placeholder="e.g. Groceries"
              value={title}
              onChange={(e) => name(e.target.value)}
            />
          </label>
          <div className="duo">
            <label>
              Amount ({c})
              <input
                required
                inputMode="decimal"
                placeholder="0.00"
                value={amount}
                onChange={(e) => set(e.target.value)}
              />
            </label>
            <label>
              Paid by
              <select value={payer} onChange={(e) => paid(e.target.value)}>
                {g.people.map((p) => (
                  <option value={p.id} key={p.id}>
                    {p.id === me ? "You" : p.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="duo">
            {["Equally", "Exact amounts"].map((v, i) => (
              <button
                type="button"
                key={v}
                className={custom === !!i ? "selected" : "secondary"}
                onClick={() => toggle(!!i)}
              >
                {v}
              </button>
            ))}
          </div>
          {g.people.map((p, i) => (
            <div className="line" key={p.id}>
              <label className="tick">
                <input
                  type="checkbox"
                  checked={!except.includes(p.id)}
                  onChange={(e) =>
                    exclude(
                      e.target.checked
                        ? except.filter((x) => x !== p.id)
                        : [...except, p.id],
                    )
                  }
                />
                {p.id === me ? "You" : p.name}
              </label>
              {custom ? (
                <input
                  disabled={except.includes(p.id)}
                  aria-label={p.name + " share"}
                  className="portion"
                  placeholder="0.00"
                  inputMode="decimal"
                  value={shares[p.id] || ""}
                  onChange={(e) =>
                    change({ ...shares, [p.id]: e.target.value })
                  }
                />
              ) : (
                <span>
                  {summary ? money(units(summary.rows[i].amount, c), c) : "—"}
                </span>
              )}
            </div>
          ))}
          {custom && summary && (
            <small>Remaining to allocate · {money(summary.diff, c)}</small>
          )}
          {err && <p role="alert">{err}</p>}
          <button className="primary" disabled={busy}>
            {original ? "Save changes" : "Save expense"}
          </button>
        </>
      )}
    </form>
  );
}
