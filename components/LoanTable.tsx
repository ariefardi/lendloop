"use client";

import { useMutation, type UsePaginatedQueryResult } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { Blank, button, ErrorText, Pager, primary, today, usePages, useSubmit } from "./ui";

type Loan = FunctionReturnType<typeof api.loans.listMine>["page"][number];
const statuses = {
  pending: { text: "Waiting for an answer", dot: "bg-tool" },
  approved: { text: "On loan", dot: "bg-ok" },
  declined: { text: "Declined", dot: "bg-muted" },
  returned: { text: "Returned", dot: "bg-muted" },
};
const short = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", timeZone: "UTC" });
const day = (date: string) => short.format(new Date(`${date}T00:00:00Z`));

const messages = {
  requested: "Request notice",
  approved: "Approval notice",
  declined: "Decline notice",
  returned: "Return notice",
  reminder: "Reminder",
};
const outcomes = { queued: "is on its way", accepted: "is on its way", sent: "sent", failed: "could not be sent" };
const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

function ago(time: number) {
  const minutes = Math.round((time - Date.now()) / 60_000);
  if (minutes > -1) return "just now";
  if (minutes > -60) return relative.format(minutes, "minute");
  if (minutes > -1440) return relative.format(Math.round(minutes / 60), "hour");
  return relative.format(Math.round(minutes / 1440), "day");
}

/** `canManage` only hides buttons. Convex checks ownership on every call. */
export function LoanTable({ loans, canManage = false, empty }: {
  loans: UsePaginatedQueryResult<Loan>;
  canManage?: boolean;
  empty: string;
}) {
  const { items, loading, pager } = usePages(loans);
  if (items.length === 0) return <Blank loading={loading}>{empty}</Blank>;
  return (
    <div className="grid gap-4">
      <div className="overflow-hidden rounded-lg border border-line bg-surface">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line text-muted">
            <tr>
              <th scope="col" className="px-4 py-3 font-semibold">Tool</th>
              <th scope="col" className="hidden px-4 py-3 font-semibold sm:table-cell">Dates</th>
              <th scope="col" className="hidden px-4 py-3 font-semibold md:table-cell">Borrower</th>
              <th scope="col" className="hidden px-4 py-3 font-semibold md:table-cell">Lender</th>
              <th scope="col" className="hidden px-4 py-3 font-semibold sm:table-cell">Status</th>
              {canManage && <th scope="col" className="hidden px-4 py-3 sm:table-cell"><span className="sr-only">Actions</span></th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {items.map((loan) => <LoanRow key={loan._id} loan={loan} canManage={canManage} />)}
          </tbody>
        </table>
      </div>
      <Pager {...pager} />
    </div>
  );
}

function LoanRow({ loan, canManage }: { loan: Loan; canManage: boolean }) {
  const respond = useMutation(api.loans.respond);
  const markReturned = useMutation(api.loans.markReturned);
  const { pending, error, submit } = useSubmit();
  const overdue = loan.status === "approved" && loan.endDate < today();
  const { text, dot } = overdue ? { text: "Overdue", dot: "bg-danger" } : statuses[loan.status];

  const dates = (
    <span className="whitespace-nowrap tabular-nums">
      <time dateTime={loan.startDate}>{day(loan.startDate)}</time>
      {loan.endDate !== loan.startDate && <> to <time dateTime={loan.endDate}>{day(loan.endDate)}</time></>}
    </span>
  );
  const status = (
    <span className={`inline-flex items-center gap-2 font-semibold ${overdue ? "text-danger" : ""}`}>
      <span aria-hidden className={`size-2.5 shrink-0 rounded-full ${dot}`} />
      {text}
    </span>
  );
  const actions = canManage && (
    <div className="flex gap-2 sm:justify-end">
      {loan.status === "pending" && (
        <>
          <button className={primary} disabled={pending} onClick={() => submit(() => respond({ loanId: loan._id, approve: true }))}>Approve</button>
          <button className={button} disabled={pending} onClick={() => submit(() => respond({ loanId: loan._id, approve: false }))}>Decline</button>
        </>
      )}
      {loan.status === "approved" && (
        <button className={`${button} whitespace-nowrap`} disabled={pending} onClick={() => submit(() => markReturned({ loanId: loan._id }))}>Mark as returned</button>
      )}
    </div>
  );

  return (
    <tr>
      <td className="px-4 py-3">
        <div className="grid gap-1">
          <h3 className="text-base font-bold wrap-anywhere">{loan.toolName}</h3>
          {/* Small screens hide the other columns, so their content moves here. */}
          <p className="text-muted md:hidden">{loan.borrowerName} borrowing from {loan.ownerName}</p>
          <div className="grid justify-items-start gap-1 sm:hidden">{dates}{status}</div>
          {loan.activity.length > 0 && (
            <ul aria-label="Automation activity" className="text-muted">
              {loan.activity.map((item) => (
                <li key={item._id} className={item.status === "failed" ? "text-danger" : ""}>
                  {messages[item.event]} {outcomes[item.status]} {ago(item.updatedAt)}
                </li>
              ))}
            </ul>
          )}
          <ErrorText>{error}</ErrorText>
          <div className="mt-2 empty:hidden sm:hidden">{actions}</div>
        </div>
      </td>
      <td className="hidden px-4 py-3 sm:table-cell">{dates}</td>
      <td className="hidden px-4 py-3 md:table-cell">{loan.borrowerName}</td>
      <td className="hidden px-4 py-3 md:table-cell">{loan.ownerName}</td>
      <td className="hidden px-4 py-3 sm:table-cell">{status}</td>
      {canManage && <td className="hidden px-4 py-3 sm:table-cell">{actions}</td>}
    </tr>
  );
}
