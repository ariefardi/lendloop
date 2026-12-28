"use client";

import { useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { api } from "@/convex/_generated/api";
import { LoanCard } from "./LoanCard";
import { ToolCard } from "./ToolCard";
import { categories, sentence, ToolForm, type Tool } from "./ToolForm";
import { ErrorText, List, panel, primary, rows, toolGrid, useSubmit } from "./ui";

// Admins only moderate, so they get their own tabs. Convex enforces the same split.
const memberViews = ["All tools", "My listings", "My requests", "Incoming requests"] as const;
const adminViews = ["All tools", "Admin"] as const;
type View = (typeof memberViews)[number] | (typeof adminViews)[number];

export function Dashboard() {
  const me = useQuery(api.users.me);
  const ensure = useMutation(api.users.ensure);
  const { error, submit } = useSubmit();
  const [view, setView] = useState<View>("All tools");
  const incoming = useQuery(api.loans.listIncoming, me?.role === "user" ? {} : "skip");
  const waiting = incoming?.filter((loan) => loan.status === "pending").length ?? 0;

  useEffect(() => {
    void submit(() => ensure());
    // Once per sign-in: this component only mounts for signed-in visitors.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!me) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        {error ? <ErrorText>{error}</ErrorText> : <p role="status" className="text-muted">Loading…</p>}
      </div>
    );
  }
  const isAdmin = me.role === "admin";
  const shown: readonly View[] = isAdmin ? adminViews : memberViews;

  return (
    <>
      <nav aria-label="Views" className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-6xl gap-6 overflow-x-auto px-4 sm:px-6">
          {shown.map((name) => (
            <button
              key={name}
              aria-current={view === name ? "page" : undefined}
              className="inline-flex min-h-12 shrink-0 items-center gap-2 border-b-4 border-transparent pt-1 text-sm font-semibold text-muted -outline-offset-4 transition-colors duration-150 hover:text-ink aria-[current]:border-tool aria-[current]:text-ink"
              onClick={() => setView(name)}
            >
              {name}
              {name === "Incoming requests" && waiting > 0 && (
                <span className="rounded bg-tool px-1.5 text-xs text-ink tabular-nums">{waiting}<span className="sr-only"> waiting</span></span>
              )}
            </button>
          ))}
        </div>
      </nav>
      <section aria-label={view} className="mx-auto grid max-w-6xl gap-6 px-4 py-8 sm:px-6 sm:py-10">
        <h1 className="signage text-3xl">{view}</h1>
        {view === "All tools" && <AllTools isAdmin={isAdmin} />}
        {view === "My listings" && <MyListings />}
        {view === "My requests" && <MyRequests />}
        {view === "Incoming requests" && <Incoming />}
        {view === "Admin" && isAdmin && <Admin />}
      </section>
    </>
  );
}

function AllTools({ isAdmin }: { isAdmin: boolean }) {
  const [category, setCategory] = useState("");
  const tools = useQuery(api.tools.list, category ? { category: category as Tool["category"] } : {});
  return (
    <>
      <div role="group" aria-label="Filter by category" className="flex flex-wrap gap-2">
        {["", ...categories].map((value) => (
          <button
            key={value}
            aria-pressed={category === value}
            className="min-h-11 rounded-md border border-line bg-surface px-4 text-sm font-semibold transition-colors duration-150 hover:border-ink aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-white"
            onClick={() => setCategory(value)}
          >
            {value ? sentence(value) : "All"}
          </button>
        ))}
      </div>
      <List items={tools} className={toolGrid} empty={isAdmin ? "No tools here yet." : "No tools here yet. List one of yours in My listings."}>{(tool) => <ToolCard tool={tool} isAdmin={isAdmin} />}</List>
    </>
  );
}

function MyListings() {
  const tools = useQuery(api.tools.listMine);
  const [adding, setAdding] = useState(false);
  return (
    <>
      {adding ? (
        <div className={`${panel} max-w-xl`}><ToolForm onDone={() => setAdding(false)} /></div>
      ) : (
        <div><button className={primary} onClick={() => setAdding(true)}>List a tool</button></div>
      )}
      <List items={tools} className={toolGrid} empty="You have not listed any tools. Start with the one you use least.">{(tool) => <ToolCard tool={tool} />}</List>
    </>
  );
}

function MyRequests() {
  const loans = useQuery(api.loans.listMine);
  return <List items={loans} className={rows} empty="You have not requested any tools. Find one in All tools.">{(loan) => <LoanCard loan={loan} />}</List>;
}

function Incoming() {
  const loans = useQuery(api.loans.listIncoming);
  return <List items={loans} className={rows} empty="No requests yet. They show up here when a neighbor asks for one of your tools.">{(loan) => <LoanCard loan={loan} canManage />}</List>;
}

function Admin() {
  const loans = useQuery(api.loans.listAll);
  const users = useQuery(api.users.list);
  const setTrusted = useMutation(api.users.setTrustedLender);
  const { pending, error, submit } = useSubmit();
  return (
    <>
      <p className="text-muted">Remove any listing from All tools.</p>
      <h2 className="text-xl font-bold">Lenders</h2>
      <ErrorText>{error}</ErrorText>
      <List items={users} className={rows} empty="No users yet.">
        {(user) => (
          <label className="flex min-h-14 cursor-pointer items-center justify-between gap-4 px-5">
            <span className="font-bold">{user.name}</span>
            <span className="flex items-center gap-3 text-sm">
              Trusted Lender
              <input type="checkbox" className="size-5 accent-ink" checked={user.trustedLender} disabled={pending} onChange={(e) => submit(() => setTrusted({ userId: user._id, trusted: e.target.checked }))} />
            </span>
          </label>
        )}
      </List>
      <h2 className="text-xl font-bold">All loans</h2>
      <List items={loans} className={rows} empty="No loans yet.">{(loan) => <LoanCard loan={loan} />}</List>
    </>
  );
}
