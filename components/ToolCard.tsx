"use client";

import { useMutation } from "convex/react";
import { BadgeCheck } from "lucide-react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import { ToolIcon } from "./ToolIcon";
import { sentence, ToolForm, type Tool } from "./ToolForm";
import { button, ErrorText, field, label, primary, today, useSubmit } from "./ui";

export function ToolCard({ tool, isAdmin = false }: { tool: Tool; isAdmin?: boolean }) {
  const [open, setOpen] = useState<"edit" | "request" | null>(null);
  const [sent, setSent] = useState(false);
  const remove = useMutation(api.tools.remove);
  const { pending, error, submit } = useSubmit();

  return (
    <article className="overflow-hidden rounded-lg border border-line bg-surface">
      <div className="pegboard relative grid h-32 place-items-center">
        <ToolIcon category={tool.category} away={tool.onLoan} />
        <span className={`absolute top-3 left-3 rounded px-2 py-0.5 text-xs font-semibold ${tool.onLoan ? "bg-ink text-white" : "bg-surface text-ok"}`}>
          {tool.onLoan ? "On loan" : "Available"}
        </span>
      </div>
      <div className="grid gap-3 p-4">
        {open === "edit" ? (
          <ToolForm tool={tool} onDone={() => setOpen(null)} />
        ) : (
          <>
            <div>
              <h3 className="text-lg leading-snug font-bold break-words">{tool.name}</h3>
              <p className="text-sm text-muted">{sentence(tool.category)}, {tool.condition}{tool.condition === "good" && " condition"}</p>
            </div>
            {tool.description && <p className="text-sm leading-relaxed break-words">{tool.description}</p>}
            <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted">
              {tool.mine ? "Your listing" : `Lent by ${tool.ownerName}`}
              {tool.trustedLender && (
                <span className="inline-flex items-center gap-1 font-semibold text-board">
                  <BadgeCheck aria-hidden size={16} /> Trusted Lender
                </span>
              )}
            </p>
            {open === "request" && (
              <RequestForm
                tool={tool}
                onDone={(ok) => {
                  setOpen(null);
                  setSent(ok);
                }}
              />
            )}
            {open === null && (
              <div className="flex flex-wrap gap-2">
                {!isAdmin && !tool.mine && !tool.onLoan && !sent && (
                  <button className={primary} onClick={() => setOpen("request")}>Request to borrow</button>
                )}
                {tool.mine && <button className={button} onClick={() => setOpen("edit")}>Edit</button>}
                {(tool.mine || isAdmin) && (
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
            )}
            {sent && <p role="status" className="text-sm font-medium text-ok">Request sent. Track it in My requests.</p>}
            <ErrorText>{error}</ErrorText>
          </>
        )}
      </div>
    </article>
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
      <div className="grid gap-3">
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
