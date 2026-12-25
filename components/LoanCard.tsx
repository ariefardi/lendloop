"use client";

import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { button, ErrorText, primary, today, useSubmit } from "./ui";

type Loan = FunctionReturnType<typeof api.loans.listMine>[number];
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
export function LoanCard({ loan, canManage = false }: { loan: Loan; canManage?: boolean }) {
  const respond = useMutation(api.loans.respond);
  const markReturned = useMutation(api.loans.markReturned);
  const { pending, error, submit } = useSubmit();
  const overdue = loan.status === "approved" && loan.endDate < today();

  const status = overdue ? { text: "Overdue", dot: "bg-danger" } : statuses[loan.status];

  return (
    <article className="grid gap-x-6 gap-y-3 p-4 sm:grid-cols-[9rem_1fr_auto] sm:items-center sm:px-5">
      <p className="font-bold tabular-nums">
        <time dateTime={loan.startDate}>{day(loan.startDate)}</time>
        {loan.endDate !== loan.startDate && <> to <time dateTime={loan.endDate}>{day(loan.endDate)}</time></>}
      </p>
      <div className="min-w-0">
        <h3 className="font-bold break-words">{loan.toolName}</h3>
        <p className="text-sm text-muted">{loan.borrowerName} borrowing from {loan.ownerName}</p>
        {loan.activity.length > 0 && (
          <ul aria-label="Automation activity" className="mt-1 text-sm text-muted">
            {loan.activity.map((item) => (
              <li key={item._id} className={item.status === "failed" ? "text-danger" : ""}>
                {messages[item.event]} {outcomes[item.status]} {ago(item.updatedAt)}
              </li>
            ))}
          </ul>
        )}
        <ErrorText>{error}</ErrorText>
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
        <p className={`mr-2 inline-flex w-full items-center sm:w-auto gap-2 text-sm font-semibold ${overdue ? "text-danger" : ""}`}>
          <span aria-hidden className={`size-2.5 rounded-full ${status.dot}`} />
          {status.text}
        </p>
        {canManage && loan.status === "pending" && (
          <>
            <button className={primary} disabled={pending} onClick={() => submit(() => respond({ loanId: loan._id, approve: true }))}>Approve</button>
            <button className={button} disabled={pending} onClick={() => submit(() => respond({ loanId: loan._id, approve: false }))}>Decline</button>
          </>
        )}
        {canManage && loan.status === "approved" && (
          <button className={button} disabled={pending} onClick={() => submit(() => markReturned({ loanId: loan._id }))}>Mark as returned</button>
        )}
      </div>
    </article>
  );
}
