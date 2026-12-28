"use client";

import { useMutation, type UsePaginatedQueryResult } from "convex/react";
import { BadgeCheck } from "lucide-react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import { ToolIcon } from "./ToolIcon";
import { sentence, ToolForm, type Tool } from "./ToolForm";
import { Blank, button, ErrorText, field, label, primary, today, useSubmit } from "./ui";

const PAGE_SIZE = 8;
/** One tool more than a page shows, which tells whether there is a next page. */
export const firstLoad = { initialNumItems: PAGE_SIZE + 1 };

export function ToolTable({ tools, isAdmin = false, empty }: {
  tools: UsePaginatedQueryResult<Tool>;
  isAdmin?: boolean;
  empty: string;
}) {
  const { results, status, loadMore } = tools;
  const [wanted, setWanted] = useState(1);
  if (results.length === 0) return <Blank loading={status !== "Exhausted"}>{empty}</Blank>;

  // Stays on the last loaded page while the next one loads, or after a removal empties a page.
  const page = Math.min(wanted, Math.ceil(results.length / PAGE_SIZE));
  const hasNext = results.length > page * PAGE_SIZE || status === "CanLoadMore";
  function next() {
    setWanted(page + 1);
    if (results.length <= (page + 1) * PAGE_SIZE) loadMore(PAGE_SIZE);
  }

  return (
    <div className="grid gap-4">
      <div className="overflow-hidden rounded-lg border border-line bg-surface">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line text-muted">
            <tr>
              <th scope="col" className="px-4 py-3 font-semibold">Tool</th>
              <th scope="col" className="hidden px-4 py-3 font-semibold md:table-cell">Category</th>
              <th scope="col" className="hidden px-4 py-3 font-semibold lg:table-cell">Condition</th>
              <th scope="col" className="hidden px-4 py-3 font-semibold md:table-cell">Lender</th>
              <th scope="col" className="hidden px-4 py-3 font-semibold sm:table-cell">Status</th>
              <th scope="col" className="hidden px-4 py-3 sm:table-cell"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {results.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((tool) => (
              <ToolRow key={tool._id} tool={tool} isAdmin={isAdmin} />
            ))}
          </tbody>
        </table>
      </div>
      {(page > 1 || hasNext) && (
        <nav aria-label="Pages" className="flex items-center justify-end gap-3">
          <p role="status" className="mr-auto text-sm text-muted tabular-nums">Page {page}</p>
          <button className={button} disabled={page === 1} onClick={() => setWanted(page - 1)}>Previous</button>
          <button className={button} disabled={!hasNext} onClick={next}>Next</button>
        </nav>
      )}
    </div>
  );
}

function Status({ onLoan }: { onLoan: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 font-semibold whitespace-nowrap">
      <span aria-hidden className={`size-2.5 rounded-full ${onLoan ? "bg-muted" : "bg-ok"}`} />
      {onLoan ? "On loan" : "Available"}
    </span>
  );
}

function ToolRow({ tool, isAdmin }: { tool: Tool; isAdmin: boolean }) {
  const [open, setOpen] = useState<"edit" | "request" | null>(null);
  const [sent, setSent] = useState(false);
  const remove = useMutation(api.tools.remove);
  const { pending, error, submit } = useSubmit();
  const lender = (
    <>
      {tool.mine ? "You" : tool.ownerName}
      {tool.trustedLender && (
        <span className="flex items-center gap-1 font-semibold whitespace-nowrap text-board">
          <BadgeCheck aria-hidden size={16} /> Trusted Lender
        </span>
      )}
    </>
  );

  const actions = (
    <div className="flex gap-2 sm:justify-end">
      {!isAdmin && !tool.mine && !tool.onLoan && !sent && open === null && (
        <button className={`${primary} whitespace-nowrap`} onClick={() => setOpen("request")}>Request to borrow</button>
      )}
      {tool.mine && open === null && <button className={button} onClick={() => setOpen("edit")}>Edit</button>}
      {(tool.mine || isAdmin) && open === null && (
        <button
          className={button}
          disabled={pending}
          onClick={() => {
            if (window.confirm(`Remove "${tool.name}"?`)) void submit(() => remove({ toolId: tool._id }));
          }}
        >
          Remove
        </button>
      )}
    </div>
  );

  return (
    <>
      <tr>
        <td className="px-4 py-3">
          <div className="flex items-start gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-md bg-board">
              <ToolIcon category={tool.category} away={tool.onLoan} size={24} />
            </span>
            <div className="grid gap-0.5">
              <h2 className="text-base font-bold wrap-anywhere">{tool.name}</h2>
              {tool.description && <p className="text-muted wrap-anywhere">{tool.description}</p>}
              {/* Small screens hide the other columns, so their content moves here. */}
              <p className="text-muted lg:hidden"><span className="md:hidden">{sentence(tool.category)}, </span>{tool.condition}{tool.condition === "good" && " condition"}</p>
              <div className="md:hidden">{lender}</div>
              <div className="grid gap-3 sm:hidden"><Status onLoan={tool.onLoan} />{actions}</div>
            </div>
          </div>
        </td>
        <td className="hidden px-4 py-3 whitespace-nowrap md:table-cell">{sentence(tool.category)}</td>
        <td className="hidden px-4 py-3 lg:table-cell">{sentence(tool.condition)}</td>
        <td className="hidden px-4 py-3 md:table-cell">{lender}</td>
        <td className="hidden px-4 py-3 sm:table-cell"><Status onLoan={tool.onLoan} /></td>
        <td className="hidden px-4 py-3 sm:table-cell">
          {actions}
        </td>
      </tr>
      {(open || sent || error) && (
        <tr>
          <td colSpan={6} className="bg-wall px-4 py-4">
            <div className="max-w-xl">
              {open === "edit" && <ToolForm tool={tool} onDone={() => setOpen(null)} />}
              {open === "request" && (
                <RequestForm
                  tool={tool}
                  onDone={(ok) => {
                    setOpen(null);
                    setSent(ok);
                  }}
                />
              )}
              {sent && <p role="status" className="font-medium text-ok">Request sent. Track it in My requests.</p>}
              <ErrorText>{error}</ErrorText>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function RequestForm({ tool, onDone }: { tool: Tool; onDone: (sent: boolean) => void }) {
  const request = useMutation(api.loans.request);
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const { pending, error, submit } = useSubmit();

  return (
    <form
      className="grid gap-3"
      onSubmit={async (event) => {
        event.preventDefault();
        if (await submit(() => request({ toolId: tool._id, startDate: start, endDate: end }))) onDone(true);
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>
          From
          <input type="date" required min={today()} value={start} onChange={(e) => setStart(e.target.value)} className={field} />
        </label>
        <label className={label}>
          Until
          <input type="date" required min={start} value={end} onChange={(e) => setEnd(e.target.value)} className={field} />
        </label>
      </div>
      <ErrorText>{error}</ErrorText>
      <div className="flex gap-2">
        <button className={primary} disabled={pending}>Send request</button>
        <button type="button" className={button} onClick={() => onDone(false)}>Cancel</button>
      </div>
    </form>
  );
}
