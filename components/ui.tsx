"use client";

import { ConvexError } from "convex/values";
import { useState, type ReactNode } from "react";

const base = "inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold transition-colors duration-150 disabled:opacity-50";
export const button = `${base} border border-line bg-surface hover:border-ink`;
export const primary = `${base} bg-tool text-ink hover:bg-tool-dark`;
export const field =
  "min-h-11 w-full rounded-md border border-muted/60 bg-surface px-3 py-2 text-base font-normal hover:border-ink";
export const label = "grid gap-1.5 text-sm font-semibold";
export const panel = "rounded-lg border border-line bg-surface p-5";

/** Runs a mutation, tracking its pending state and any message worth showing. */
export function useSubmit() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(work: () => Promise<unknown>) {
    setPending(true);
    setError(null);
    try {
      await work();
      return true;
    } catch (cause) {
      setError(cause instanceof ConvexError ? String(cause.data) : "Something went wrong. Please try again.");
      return false;
    } finally {
      setPending(false);
    }
  }
  return { pending, error, submit };
}

export function ErrorText({ children }: { children: ReactNode }) {
  return children ? <p role="alert" className="text-sm font-medium text-danger">{children}</p> : null;
}

/** What a list or table shows while it loads or has nothing in it. */
export function Blank({ loading, children }: { loading: boolean; children: ReactNode }) {
  if (loading) return <p role="status" className="py-10 text-muted">Loading…</p>;
  return <div className="rounded-lg border border-dashed border-muted/50 px-6 py-12 text-center text-muted">{children}</div>;
}

export function List<T extends { _id: string }>({ items, empty, className, children }: {
  items: T[] | undefined;
  empty: ReactNode;
  className: string;
  children: (item: T) => ReactNode;
}) {
  if (!items?.length) return <Blank loading={!items}>{empty}</Blank>;
  return <ul className={className}>{items.map((item) => <li key={item._id}>{children(item)}</li>)}</ul>;
}

export const rows = "divide-y divide-line rounded-lg border border-line bg-surface";

/** Today in the visitor's own time zone, as YYYY-MM-DD. */
export function today() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}
