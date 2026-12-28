"use client";

import type { UsePaginatedQueryResult } from "convex/react";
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

const PAGE_SIZE = 8;
/** One item more than a page shows, which tells whether there is a next page. */
export const firstLoad = { initialNumItems: PAGE_SIZE + 1 };

/** Splits a paged Convex query into pages, loading more only when they are opened. */
export function usePages<T>({ results, status, loadMore }: UsePaginatedQueryResult<T>) {
  const [wanted, setWanted] = useState(1);
  // Stays on the last loaded page while the next one loads, or after a removal empties a page.
  const page = Math.max(1, Math.min(wanted, Math.ceil(results.length / PAGE_SIZE)));
  const hasNext = results.length > page * PAGE_SIZE || status === "CanLoadMore";
  return {
    items: results.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    loading: results.length === 0 && status !== "Exhausted",
    pager: {
      page,
      hasNext,
      onPrevious: () => setWanted(page - 1),
      onNext: () => {
        setWanted(page + 1);
        if (results.length <= (page + 1) * PAGE_SIZE) loadMore(PAGE_SIZE);
      },
    },
  };
}

export function Pager({ page, hasNext, onPrevious, onNext }: ReturnType<typeof usePages>["pager"]) {
  if (page === 1 && !hasNext) return null;
  return (
    <nav aria-label="Pages" className="flex items-center justify-end gap-3">
      <p role="status" className="mr-auto text-sm text-muted tabular-nums">Page {page}</p>
      <button className={button} disabled={page === 1} onClick={onPrevious}>Previous</button>
      <button className={button} disabled={!hasNext} onClick={onNext}>Next</button>
    </nav>
  );
}

export const rows = "divide-y divide-line rounded-lg border border-line bg-surface";

/** Today in the visitor's own time zone, as YYYY-MM-DD. */
export function today() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}
