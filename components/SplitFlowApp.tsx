"use client";
import { useEffect, useState } from "react";
import { useAccount, useSignMessage } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import {
  Wallet,
  Plus,
  ArrowLeftRight,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  ChevronDown,
  Eye,
  EyeOff,
  Utensils,
  House,
  Palmtree,
  Clapperboard,
  BriefcaseBusiness,
  ShoppingBasket,
  CarFront,
  Wifi,
  Coffee,
  Zap,
  Users,
  ReceiptText,
  Search,
  Download,
  Share2,
  Trash2,
  Check,
  UserPlus,
  LayoutGrid,
  History,
  Smartphone,
  Globe,
  CheckCircle2,
  Pencil,
} from "lucide-react";
import {
  activePlan,
  api,
  decimal,
  download,
  fromShared,
  impact,
  localKey,
  money,
  moves,
  samples,
  short,
  totals,
  units,
  type Book,
  type Bill,
  type Currency,
  type Move,
  type Payment as Entry,
} from "../lib/ledger";
import type { GroupDetail, GroupSummary } from "../lib/types";
import { Modal, PeopleForm, ExpenseForm } from "./Forms";
import { localRequestId, outstandingMove } from "../lib/pending";
import { WalletControl, Payment, Explorer } from "./Payment";

const tabs = ["Overview", "Groups", "Activity"],
  icons = [LayoutGrid, Users, History];
type WindowName =
  | "wallet"
  | "new"
  | "expense"
  | "member"
  | "details"
  | "settle"
  | "record"
  | "send"
  | "manage"
  | "workspace"
  | "payment";
const today = (iso: string) => {
  const d = new Date(iso),
    now = new Date(),
    day = (x: Date) => x.toDateString();
  if (day(d) === day(now)) return "Today";
  now.setDate(now.getDate() - 1);
  if (day(d) === day(now)) return "Yesterday";
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
  });
};
function Emblem({ name, group = false }: { name: string; group?: boolean }) {
  const [Icon, tone] = (
    /trip|goa|holiday/i.test(name)
      ? [Palmtree, "aqua"]
      : /flat|home|rent|villa/i.test(name)
        ? [House, "lilac"]
        : /weekend|film|movie/i.test(name)
          ? [Clapperboard, "pink"]
          : /office|work/i.test(name)
            ? [BriefcaseBusiness, "blue"]
            : /grocer|shop/i.test(name)
              ? [ShoppingBasket, "mint"]
              : /taxi|cab|ride/i.test(name)
                ? [CarFront, "blue"]
                : /wi-fi|internet/i.test(name)
                  ? [Wifi, "lilac"]
                  : /coffee/i.test(name)
                    ? [Coffee, "peach"]
                    : /electric/i.test(name)
                      ? [Zap, "peach"]
                      : /dinner|lunch|food|pizza/i.test(name)
                        ? [Utensils, "peach"]
                        : group
                          ? [Users, "mint"]
                          : [ReceiptText, "blue"]
  ) as [typeof Users, string];
  return (
    <i className={"tile " + tone}>
      <Icon />
    </i>
  );
}
const tone = (n: bigint) =>
  n > 0n ? "positive" : n < 0n ? "negative" : "quiet";

const getCloud = async (id: string) =>
  fromShared(await api<GroupDetail>("groups/" + id));
const message = (e: unknown) =>
  e instanceof Error ? e.message : "Something went wrong. Please try again.";
export default function SplitFlowApp() {
  const { address } = useAccount(),
    { signMessageAsync } = useSignMessage();
  const [mode, modeTo] = useState<"sample" | "local" | "shared">("sample"),
    [local, setLocal] = useState<Book[]>([]),
    [demo, reset] = useState<Book[]>([]),
    [ready, loaded] = useState(false);
  const [page, setPage] = useState(0),
    [gid, select] = useState(""),
    [modal, show] = useState<WindowName | null>(null);
  const [choice, choose] = useState<Currency>("USDC"),
    [hidden, hide] = useState(false),
    [query, search] = useState(""),
    [filter, filterBy] = useState("");
  const [item, details] = useState<{
    book: Book;
    bill?: Bill;
    payment?: Entry;
    move?: Move;
  } | null>(null);
  const [paying, setPaying] = useState(false);
  const [error, fail] = useState(""),
    [busy, lock] = useState(false),
    [toast, notify] = useState(""),
    [partial, setAmount] = useState("");
  const cloud = mode === "shared",
    sample = mode === "sample",
    me = cloud ? address?.toLowerCase() || "" : "me";
  const shared = useQuery({
    queryKey: ["books", me],
    enabled: cloud && !!address,
    queryFn: async () => {
      const data = await api<{ groups: GroupSummary[] }>("groups");
      return Promise.all(data.groups.map((g) => getCloud(g.id)));
    },
    refetchInterval: 30000,
    retry: false,
  });
  useEffect(() => {
    reset(samples(Date.now()));
    try {
      const saved = localStorage.getItem(localKey);
      if (saved) {
        setLocal(JSON.parse(saved));
        modeTo("local");
      }
    } catch {
      fail(
        "Unable to read this browser’s saved groups. Check storage permissions.",
      );
    }
    loaded(true);
    function sync(e: StorageEvent) {
      if (e.key === localKey) {
        setLocal(JSON.parse(e.newValue || "[]"));
        show(null);
        setPaying(false);
        notify("Groups updated in another tab.");
      }
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => notify(""), 3200);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    if (cloud) {
      setPaying(false);
      show(null);
      select("");
      modeTo("local");
    }
  }, [address]);
  const books = cloud ? shared.data || [] : sample ? demo : local;
  const current = books.find((g) => g.id === gid),
    scope = current ? [current] : books;
  const currencies = [...new Set(scope.map((g) => g.currency))];
  const c = currencies.includes(choice)
    ? choice
    : currencies[0] || (cloud || sample ? "USDC" : "INR");
  const visible = scope.filter((g) => g.currency === c),
    { net, owe, owed } = totals(visible, me);
  const selected = books.find((g) => g.id === item?.book.id) || item?.book,
    bill = item?.bill,
    payment = item?.payment,
    move = item?.move;
  const name = (g: Book, id: string) =>
    id === me ? "You" : g.people.find((p) => p.id === id)?.name || short(id);
  function open(w: WindowName | null, g?: Book, b?: Bill, m?: Move, p?: Entry) {
    fail("");
    details(g ? { book: g, bill: b, move: m, payment: p } : null);
    show(w);
    setAmount(m && g ? decimal(m.units, g.currency) : "");
  }
  function nav(index: number, id = "") {
    select(id);
    setPage(index);
    search("");
    filterBy("");
    open(null);
    window.scrollTo(0, 0);
  }
  function startLocal(groups: Book[]) {
    if (JSON.stringify(local) !== (localStorage.getItem(localKey) || "[]"))
      throw Error("Groups changed. Refresh before saving.");
    localStorage.setItem(localKey, JSON.stringify(groups));
    setLocal(groups);
    modeTo("local");
    nav(0);
  }
  function store(list: Book[]) {
    if (sample) {
      reset(list);
      return;
    }
    if (JSON.stringify(local) !== (localStorage.getItem(localKey) || "[]"))
      throw Error("Groups changed. Refresh to see the latest version.");
    localStorage.setItem(localKey, JSON.stringify(list));
    setLocal(list);
  }
  function replace(g: Book) {
    store(books.map((x) => (x.id === g.id ? g : x)));
  }
  async function act(fn: () => Promise<void>, success = "") {
    if (busy) return;
    lock(true);
    fail("");
    try {
      await fn();
      if (success) notify(success);
    } catch (e) {
      fail(message(e));
    } finally {
      lock(false);
    }
  }
  async function update(path: string, data: unknown = {}, method = "POST") {
    const result = await api<{ group?: { id: string } }>(path, data, method);
    await shared.refetch();
    return result;
  }
  async function signIn() {
    const challenge = await api<{ message: string }>(
      "auth/challenge?address=" + address,
    );
    if (
      !challenge.message.startsWith(
        "SplitFlow wallet sign-in\nNetwork: Arc Mainnet (5042)\nWallet: " +
          address?.toLowerCase() +
          "\nDomain: " +
          location.host +
          "\n",
      )
    )
      throw Error("Unexpected wallet challenge");
    const signature = await signMessageAsync({ message: challenge.message });
    await api("auth/verify", { ...challenge, signature });
    modeTo("shared");
    nav(0);
  }
  async function share(text: string) {
    if (navigator.share) {
      try {
        await navigator.share({ text });
      } catch (e) {
        if ((e as Error).name !== "AbortError") throw e;
      }
    } else {
      await navigator.clipboard.writeText(text);
      notify("Copied to clipboard");
    }
  }
  function summary(g: Book) {
    return [
      g.name + " · " + g.currency,
      ...moves(g).map(
        (m) =>
          name(g, m.from) +
          " → " +
          name(g, m.to) +
          "  " +
          decimal(m.units, g.currency),
      ),
      moves(g).length ? "" : "All settled",
    ]
      .join("\n")
      .replaceAll(/\bYou\b/g, "Me");
  }
  const activity = scope
    .flatMap((g) => [
      ...g.bills.map((b) => ({ g, b, p: undefined, date: b.date })),
      ...g.payments.map((p) => ({ g, p, b: undefined, date: p.date })),
    ])
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
    .filter(
      ({ g, b, p }) =>
        (!filter || g.id === filter) &&
        [
          g.name,
          b?.title,
          p ? "Payment" : "",
          name(g, b?.payer || p?.from || ""),
          p ? name(g, p.to) : "",
        ]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    );
  function list(limit?: number) {
    return (
      <>
        {activity.slice(0, limit).map(({ g, b, p, date }) => {
          const n = b
            ? impact(b, me, g.currency)
            : units(p!.amount, g.currency);
          return (
            <button
              className="row"
              key={b?.id || p?.id}
              onClick={() =>
                open(b ? "details" : "payment", g, b, undefined, p)
              }
            >
              {b ? (
                <Emblem name={b.title} />
              ) : (
                <i className="tile mint">
                  <Check />
                </i>
              )}
              <span className="grow">
                <strong>{b?.title || "Payment recorded"}</strong>
                <small>
                  {current
                    ? b
                      ? name(g, b.payer) + " paid"
                      : name(g, p!.from) + " → " + name(g, p!.to)
                    : g.name}{" "}
                  <em>·</em> {today(date)}
                </small>
              </span>
              <span className="right">
                <strong className={p ? "" : tone(n)}>
                  {hidden ? "••••" : money(n, g.currency, !!b)}
                  {currencies.length > 1 ? " " + g.currency : ""}
                </strong>
                <small>
                  {p
                    ? "Settled"
                    : n > 0n
                      ? "You lent"
                      : n < 0n
                        ? "You borrowed"
                        : "No change"}
                </small>
              </span>
            </button>
          );
        })}
        {!activity.length && (
          <div className="empty">
            <ReceiptText />
            <p>
              {query || filter ? "No matching activity" : "No expenses yet"}
            </p>
            {!query && !filter && (
              <button className="text" onClick={add}>
                <Plus /> Add expense
              </button>
            )}
          </div>
        )}
      </>
    );
  }
  function groupList() {
    return (
      <>
        {books.map((g) => {
          const n = totals([g], me).net;
          return (
            <button className="row" key={g.id} onClick={() => nav(1, g.id)}>
              <Emblem name={g.name} group />
              <span className="grow">
                <strong>{g.name}</strong>
                <small>
                  {g.people.length} members
                  {currencies.length > 1 ? " · " + g.currency : ""}
                </small>
              </span>
              <span className={"right " + tone(n)}>
                <strong>
                  {hidden ? "••••" : n ? money(n, g.currency, true) : "Settled"}
                </strong>
              </span>
              <ChevronRight />
            </button>
          );
        })}
        {!books.length && (
          <div className="empty">
            <Users />
            <p>Create a group for a trip, home or meal.</p>
          </div>
        )}
        <button className="create" onClick={() => open("new")}>
          <Plus />
          New group
        </button>
      </>
    );
  }
  function add() {
    open(books.length ? "expense" : "new", current || visible[0]);
  }
  const navBar = (
    <nav>
      {tabs.map((t, i) => {
        const Icon = icons[i];
        return (
          <button
            key={t}
            aria-current={page === i ? "page" : undefined}
            onClick={() => nav(i)}
          >
            <Icon />
            {t}
          </button>
        );
      })}
    </nav>
  );
  const labels = {
    wallet: "Arc wallet",
    new: "New group",
    expense: bill ? "Edit expense" : "Add expense",
    member: "Add member",
    details: "Expense details",
    settle: "Settle up",
    record: "Record a payment",
    send: "Review payment",
    manage: "Group settings",
    workspace: "Workspace",
    payment: "Payment details",
  };
  const amount = (n: bigint) => (hidden ? "••••" : money(n, c));
  const canManage = (g: Book) => !g.cloud || g.cloud.viewerRole !== "member";
  return (
    <>
      <header>
        <div className="wrap">
          <button className="brand" onClick={() => nav(0)}>
            <i />
            SplitFlow
          </button>
          {navBar}
          <div className="actions">
            <span className="network">
              <i />
              Arc Mainnet
            </span>
            <button className="secondary wallet" onClick={() => open("wallet")}>
              <Wallet />
              {address ? short(address) : "Connect wallet"}
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        {current && (
          <button className="back text" onClick={() => nav(1)}>
            <ArrowLeft />
            All groups
          </button>
        )}
        <div className="top">
          <div className="title">
            <h1>{current?.name || tabs[page]}</h1>
            <button className="chip" onClick={() => open("workspace")}>
              {sample ? "Demo" : cloud ? "Shared" : "On device"}
              <ChevronDown />
            </button>
          </div>
          <div className="actions">
            {current && (
              <button
                className="secondary manage"
                onClick={() => open("manage", current)}
              >
                <Users />
                {current.people.length} members
              </button>
            )}
            {page === 1 && !current ? (
              <button className="primary" onClick={() => open("new")}>
                <Plus />
                New group
              </button>
            ) : (
              <>
                <button className="secondary" onClick={() => open("settle")}>
                  <ArrowLeftRight />
                  Settle up
                </button>
                <button className="primary" onClick={add}>
                  <Plus />
                  Add expense
                </button>
              </>
            )}
          </div>
        </div>
        {!modal && error && <p role="alert">{error}</p>}
        {cloud && shared.error ? (
          <section className="panel stack">
            <h2>Shared groups unavailable</h2>
            <p>{shared.error.message}. Your on-device groups stay separate.</p>
            <button className="secondary" onClick={() => shared.refetch()}>
              Retry
            </button>
            <button
              className="primary"
              onClick={() => {
                modeTo("local");
                nav(0);
              }}
            >
              Use device groups
            </button>
          </section>
        ) : !ready || (cloud && shared.isLoading) ? (
          <div className="balance loading">Loading groups…</div>
        ) : (
          <>
            {(page === 0 || current) && (
              <div className="balance">
                <div className="caption">
                  Net balance
                  <button
                    aria-label={hidden ? "Show amounts" : "Hide amounts"}
                    onClick={() => hide(!hidden)}
                  >
                    {hidden ? <EyeOff /> : <Eye />}
                  </button>
                </div>
                <div className="value">
                  <b>{amount(net)}</b>
                  {currencies.length > 1 ? (
                    <select
                      aria-label="Currency"
                      value={c}
                      onChange={(e) => choose(e.target.value as Currency)}
                    >
                      {currencies.map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  ) : (
                    <span>{c}</span>
                  )}
                </div>
                <div className="metrics">
                  <div>
                    <i>
                      <ArrowDownLeft />
                    </i>
                    <span>
                      You’re owed<strong>{amount(owed)}</strong>
                    </span>
                  </div>
                  <div>
                    <i>
                      <ArrowUpRight />
                    </i>
                    <span>
                      You owe<strong>{amount(owe)}</strong>
                    </span>
                  </div>
                </div>
              </div>
            )}
            {page === 0 ? (
              <div className="columns">
                <section className="panel">
                  <div className="line">
                    <h2>Recent activity</h2>
                    <button className="text" onClick={() => nav(2)}>
                      View all <ArrowRight />
                    </button>
                  </div>
                  {list(5)}
                </section>
                <section className="panel">
                  <div className="line">
                    <h2>Your groups</h2>
                    <button className="text" onClick={() => nav(1)}>
                      View all <ArrowRight />
                    </button>
                  </div>
                  {groupList()}
                </section>
              </div>
            ) : page === 1 && !current ? (
              <section className="panel">
                <h2>Your groups</h2>
                {groupList()}
              </section>
            ) : (
              <div className={current ? "columns" : ""}>
                <section className="panel">
                  <div className="tools">
                    <label className="search">
                      <Search />
                      <input
                        aria-label="Search activity"
                        value={query}
                        onChange={(e) => search(e.target.value)}
                        placeholder="Search activity"
                      />
                    </label>
                    {!current && (
                      <select
                        aria-label="Filter groups"
                        value={filter}
                        onChange={(e) => filterBy(e.target.value)}
                      >
                        <option value="">All groups</option>
                        {books.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                  {list()}
                </section>
                {current && (
                  <section className="panel">
                    <div className="line">
                      <h2>Balances</h2>
                      <button
                        className="icon"
                        aria-label="Share balances"
                        onClick={() => act(() => share(summary(current)))}
                      >
                        <Share2 />
                      </button>
                    </div>
                    {current.people.map((p) => {
                      const n = totals([current], p.id).net;
                      return (
                        <div key={p.id} className="row">
                          <span className="avatar">
                            {name(current, p.id)[0]}
                          </span>
                          <strong className="grow">
                            {name(current, p.id)}
                          </strong>
                          <strong className={tone(n)}>
                            {hidden ? "••••" : money(n, c, true)}
                          </strong>
                        </div>
                      );
                    })}
                    <button
                      className="create"
                      onClick={() => open("manage", current)}
                    >
                      Manage group <ChevronRight />
                    </button>
                  </section>
                )}
              </div>
            )}
          </>
        )}
        <footer>
          <span>
            {sample
              ? "Demo data · Payments disabled"
              : cloud
                ? "Shared groups · USDC"
                : "Saved in this browser"}
          </span>
          <button
            className="text"
            onClick={() => (sample ? open("new") : open("workspace"))}
          >
            {sample ? "Start your own group" : "Switch workspace"}
            <ArrowRight />
          </button>
        </footer>
      </main>
      {modal && (
        <Modal
          title={labels[modal]}
          close={() => !busy && !paying && open(null)}
        >
          {modal === "workspace" && (
            <>
              <button
                className="secondary"
                onClick={() => {
                  modeTo("local");
                  nav(0);
                }}
              >
                <Smartphone />
                On this device · {local.length} groups
              </button>
              <button className="secondary" onClick={() => open("wallet")}>
                <Globe />
                Shared wallet groups
              </button>
              <button
                className="secondary"
                onClick={() => {
                  modeTo("sample");
                  nav(0);
                }}
              >
                Explore demo groups
              </button>
              <p>
                Demo expenses are temporary. Start your own group to save bills
                on this device.
              </p>
            </>
          )}
          {modal === "wallet" && (
            <>
              <small>Arc Mainnet · USDC</small>
              <WalletControl />
              {address && (
                <>
                  <code>{address}</code>
                  <p>
                    Sign a free message to access shared wallet groups.
                    On-device groups stay in this browser.
                  </p>
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => act(signIn)}
                  >
                    Sign in to shared groups
                  </button>
                </>
              )}
            </>
          )}
          {(modal === "new" || modal === "member") && (
            <PeopleForm
              group={modal === "member" ? selected : undefined}
              me={me}
              shared={cloud}
              busy={busy}
              save={async (name, currency, people) =>
                act(async () => {
                  if (modal === "member" && selected) {
                    if (cloud)
                      await update("groups/" + selected.id + "/members", {
                        wallet: people[0].id,
                        name: people[0].name,
                      });
                    else
                      replace({
                        ...selected,
                        people: [...selected.people, ...people],
                      });
                    open(null);
                    return;
                  }
                  let id = crypto.randomUUID() as string;
                  if (cloud) {
                    const result = await update("groups", {
                      name,
                      members: people.map((p) => ({
                        wallet: p.id,
                        name: p.name,
                      })),
                    });
                    id = result.group!.id;
                  } else
                    startLocal([
                      {
                        id,
                        name,
                        currency,
                        people: [{ name: "You", id: "me" }, ...people],
                        bills: [],
                        payments: [],
                      },
                      ...local,
                    ]);
                  choose(currency);
                  nav(1, id);
                }, "Group saved")
              }
            />
          )}
          {modal === "expense" && selected && (
            <>
              {sample && (
                <small>
                  Temporary demo ·{" "}
                  <button className="text" onClick={() => open("new")}>
                    Create a real group
                  </button>
                </small>
              )}
              <ExpenseForm
                books={books}
                initial={selected}
                me={me}
                busy={busy}
                original={bill}
                newGroup={() => open("new")}
                save={async (g, b) =>
                  act(async () => {
                    if (cloud)
                      await update("groups/" + g.id + "/expenses", {
                        amount: b.total,
                        description: b.title,
                        paidBy: b.payer,
                        splitType: "custom",
                        customSplits: b.shares.map((s) => ({
                          wallet: s.id,
                          amount: s.amount,
                        })),
                      });
                    else
                      replace({
                        ...g,
                        bills: bill
                          ? g.bills.map((x) => (x.id === b.id ? b : x))
                          : [b, ...g.bills],
                      });
                    choose(g.currency);
                    open(null);
                    search("");
                    filterBy("");
                  }, "Expense saved")
                }
              />
            </>
          )}
          {modal === "manage" && selected && (
            <>
              <strong>
                {selected.name} · {selected.currency}
              </strong>
              {selected.people.map((p) => (
                <div key={p.id}>
                  <b>{name(selected, p.id)}</b>
                  {cloud && <code>{p.id}</code>}
                </div>
              ))}
              {canManage(selected) && !activePlan(selected) && (
                <button
                  className="secondary"
                  onClick={() => open("member", selected)}
                >
                  <UserPlus />
                  Add member
                </button>
              )}
              <button className="secondary" onClick={() => download(selected)}>
                <Download />
                Export CSV
              </button>
              <button
                className="secondary"
                onClick={() => act(() => share(summary(selected)))}
              >
                <Share2 />
                Share balances
              </button>
              {(!cloud ||
                (selected.cloud?.viewerRole === "owner" &&
                  !selected.bills.length)) && (
                <button
                  className="danger text"
                  onClick={() => {
                    if (
                      confirm(
                        "Delete this group and its history? This cannot be undone.",
                      )
                    )
                      void act(async () => {
                        if (cloud)
                          await update("groups/" + selected.id, null, "DELETE");
                        else {
                          if (
                            !sample &&
                            outstandingMove(selected, localStorage)
                          )
                            throw Error(
                              "Verify the pending transfer in Settle up before deleting this group.",
                            );
                          store(books.filter((g) => g.id !== selected.id));
                        }
                        nav(0);
                      });
                  }}
                >
                  <Trash2 />
                  Delete group
                </button>
              )}
            </>
          )}
          {modal === "details" && selected && bill && (
            <>
              <strong>
                {selected.name} · {today(bill.date)}
              </strong>
              <h2>{bill.title}</h2>
              <p>
                {name(selected, bill.payer)} paid{" "}
                {money(units(bill.total, selected.currency), selected.currency)}{" "}
                {selected.currency}
              </p>
              {bill.shares.map((s) => (
                <div key={s.id} className="line">
                  <span>{name(selected, s.id)}</span>
                  <b>
                    {money(
                      units(s.amount, selected.currency),
                      selected.currency,
                    )}
                  </b>
                  {s.token && !s.paid && !activePlan(selected) && (
                    <button
                      className="text"
                      onClick={() =>
                        act(() => share(location.origin + "/pay/" + s.token))
                      }
                    >
                      <Share2 />
                      Request
                    </button>
                  )}
                </div>
              ))}
              {!cloud && (
                <button
                  className="secondary"
                  onClick={() => open("expense", selected, bill)}
                >
                  <Pencil />
                  Edit expense
                </button>
              )}
              {(!cloud || canManage(selected) || bill.creator === me) && (
                <button
                  className="text danger"
                  onClick={() => {
                    if (
                      confirm(
                        "Delete expense? Any payments already recorded stay in the ledger.",
                      )
                    )
                      void act(async () => {
                        if (cloud)
                          await update("expenses/" + bill.id, null, "DELETE");
                        else
                          replace({
                            ...selected,
                            bills: selected.bills.filter(
                              (b) => b.id !== bill.id,
                            ),
                          });
                        open(null);
                      });
                  }}
                >
                  <Trash2 />
                  Delete expense
                </button>
              )}
            </>
          )}
          {modal === "payment" && selected && payment && (
            <>
              <strong>{selected.name}</strong>
              <p>
                {name(selected, payment.from)} → {name(selected, payment.to)} ·{" "}
                {payment.amount} {selected.currency}
              </p>
              {payment.hash ? (
                <Explorer hash={payment.hash} />
              ) : (
                <button
                  className="text danger"
                  onClick={() => {
                    if (confirm("Remove this manual payment?"))
                      void act(async () => {
                        replace({
                          ...selected,
                          payments: selected.payments.filter(
                            (p) => p.id !== payment.id,
                          ),
                        });
                        open(null);
                      });
                  }}
                >
                  Undo record
                </button>
              )}
            </>
          )}
          {modal === "settle" && (
            <>
              {!scope.length && (
                <p>Add a group and an expense to get started.</p>
              )}
              {scope.map((g) => {
                const plan = activePlan(g),
                  steps = moves(g);
                if (mode === "local" && g.currency === "USDC") {
                  try {
                    const original = outstandingMove(g, localStorage);
                    if (original)
                      return (
                        <section key={g.id} className="plan stack">
                          <strong>{g.name} · Pending transfer</strong>
                          <p>
                            Verify the previous payment of{" "}
                            {decimal(original.units, "USDC")} USDC to{" "}
                            {name(g, original.to)} before settling the remaining
                            balance.
                          </p>
                          <button
                            className="primary"
                            onClick={() => open("send", g, undefined, original)}
                          >
                            Review submitted transfer
                          </button>
                        </section>
                      );
                  } catch {
                    return (
                      <p key={g.id} role="alert">
                        Cannot read pending payments for {g.name}. Check your
                        wallet history and browser storage.
                      </p>
                    );
                  }
                }
                const path = "groups/" + g.id + "/settlements";
                return (
                  <section className="stack plan" key={g.id}>
                    <div className="line">
                      <strong>
                        {g.name} · {g.currency}
                      </strong>
                      <button
                        className="icon"
                        aria-label="Share balances"
                        onClick={() => act(() => share(summary(g)))}
                      >
                        <Share2 />
                      </button>
                    </div>
                    {!steps.length && <small>All settled</small>}
                    {steps.map((t) => (
                      <div className="line" key={t.from + t.to}>
                        <span>
                          {name(g, t.from)} → {name(g, t.to)}
                        </span>
                        <b>{money(t.units, g.currency)}</b>
                        {!cloud ? (
                          <button
                            className="text"
                            onClick={() => open("record", g, undefined, t)}
                          >
                            {!sample && g.currency === "USDC" && t.from === me
                              ? "Settle"
                              : "Record"}{" "}
                            <ChevronRight />
                          </button>
                        ) : plan && t.from === me ? (
                          <button
                            className="secondary"
                            onClick={() => open("send", g, undefined, t)}
                          >
                            Pay
                          </button>
                        ) : null}
                      </div>
                    ))}
                    {cloud &&
                      !plan &&
                      g.cloud?.splits.some((s) => s.status === "pending") && (
                        <>
                          <small>
                            Creating a plan pauses individual payment links
                            until the plan is cancelled or completed.
                          </small>
                          <button
                            className="primary"
                            disabled={busy}
                            onClick={() =>
                              act(async () => {
                                await update(path);
                              })
                            }
                          >
                            Create settlement plan
                          </button>
                        </>
                      )}
                    {plan && (
                      <>
                        <button
                          className="text"
                          onClick={() =>
                            act(async () => {
                              await shared.refetch();
                            })
                          }
                          disabled={busy}
                        >
                          Refresh remaining payments
                        </button>
                        <button
                          className="text danger"
                          disabled={busy}
                          onClick={() =>
                            act(async () => {
                              await update(path, null, "DELETE");
                            })
                          }
                        >
                          Cancel plan
                        </button>
                      </>
                    )}
                  </section>
                );
              })}
            </>
          )}
          {modal === "record" && selected && move && (
            <>
              <strong>
                {selected.name} · {name(selected, move.from)} →{" "}
                {name(selected, move.to)}
              </strong>
              <p>
                Record money already paid by cash, UPI or bank transfer. This
                action only updates this ledger.
              </p>
              <label>
                Amount ({selected.currency})
                <input
                  inputMode="decimal"
                  value={partial}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </label>
              <button
                className="primary"
                disabled={busy}
                onClick={() =>
                  act(async () => {
                    const n = units(partial, selected.currency);
                    if (n <= 0n || n > move.units)
                      throw Error(
                        "Enter an amount up to " +
                          decimal(move.units, selected.currency),
                      );
                    replace({
                      ...selected,
                      payments: [
                        {
                          id: crypto.randomUUID(),
                          amount: decimal(n, selected.currency),
                          from: move.from,
                          to: move.to,
                          date: new Date().toISOString(),
                        },
                        ...selected.payments,
                      ],
                    });
                    open(null);
                  }, "Payment recorded")
                }
              >
                <CheckCircle2 />
                Record payment
              </button>
              {!sample && selected.currency === "USDC" && move.from === me && (
                <button
                  className="secondary"
                  onClick={() => open("send", selected, undefined, move)}
                >
                  <Wallet />
                  Pay full balance on Arc
                </button>
              )}
            </>
          )}
          {modal === "send" &&
            selected &&
            move &&
            !sample &&
            move.from === me && (
              <Payment
                onBusy={setPaying}
                requestId={move.transferId || localRequestId(selected.id)}
                member={cloud ? undefined : move.to}
                from={cloud ? me : undefined}
                to={cloud ? move.to : undefined}
                amount={decimal(move.units, "USDC")}
                label={selected.name + " · Pay " + name(selected, move.to)}
                check={async () => {
                  if (cloud) {
                    const fresh = await getCloud(selected.id);
                    if (
                      !moves(fresh).some(
                        (t) =>
                          t.from === me &&
                          t.to === move.to &&
                          t.units === move.units &&
                          t.transferId === move.transferId,
                      )
                    )
                      throw Error("Settlement changed. Refresh the group.");
                  } else if (
                    JSON.stringify(local) !== localStorage.getItem(localKey)
                  )
                    throw Error("Balance changed. Refresh the group.");
                }}
                complete={async (hash) => {
                  if (cloud)
                    await update(
                      "settlements/" + move.transferId + "/confirm",
                      { txHash: hash },
                    );
                  else if (
                    !selected.payments.some(
                      (p) => p.hash?.toLowerCase() === hash.toLowerCase(),
                    )
                  )
                    replace({
                      ...selected,
                      payments: [
                        {
                          id: crypto.randomUUID(),
                          hash,
                          date: new Date().toISOString(),
                          amount: decimal(move.units, "USDC"),
                          from: me,
                          to: move.to,
                        },
                        ...selected.payments,
                      ],
                    });
                  open(null);
                  notify("Payment verified");
                }}
              />
            )}
          {error && <p role="alert">{error}</p>}
        </Modal>
      )}
      {toast && <div role="status">{toast}</div>}
    </>
  );
}
