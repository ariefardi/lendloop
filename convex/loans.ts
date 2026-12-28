import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { notify, recentActivity } from "./automation";
import { requireAdmin, requireMember, requireUser } from "./lib/auth";
import { paged } from "./lib/paging";

const DAY_MS = 86_400_000;
const MAX_LOAN_DAYS = 90;
const MAX_PENDING_PER_TOOL = 50;

/** Milliseconds for a real YYYY-MM-DD day. Rejects values such as 2026-02-30. */
function parseDay(value: string) {
  const time = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== value) {
    throw new ConvexError("Enter valid dates.");
  }
  return time;
}

async function describe(ctx: QueryCtx, loan: Doc<"loans">) {
  const [tool, owner, borrower, activity] = await Promise.all([
    ctx.db.get("tools", loan.toolId),
    ctx.db.get("users", loan.ownerId),
    ctx.db.get("users", loan.borrowerId),
    recentActivity(ctx, loan._id),
  ]);
  return {
    _id: loan._id,
    toolName: tool?.name ?? "Removed tool",
    ownerName: owner?.name ?? "Neighbor",
    borrowerName: borrower?.name ?? "Neighbor",
    startDate: loan.startDate,
    endDate: loan.endDate,
    status: loan.status,
    activity,
  };
}

/** Loads a loan only for the tool's owner, whoever else is asking. */
async function ownedLoan(ctx: MutationCtx, loanId: Id<"loans">) {
  const user = await requireUser(ctx);
  const loan = await ctx.db.get("loans", loanId);
  if (!loan || loan.ownerId !== user._id) throw new ConvexError("Request not found.");
  return loan;
}

export const request = mutation({
  args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() },
  handler: async (ctx, { toolId, startDate, endDate }) => {
    const user = await requireMember(ctx);
    const start = parseDay(startDate);
    const end = parseDay(endDate);
    if (end < start) throw new ConvexError("The end date must be on or after the start date.");
    if (end - start > MAX_LOAN_DAYS * DAY_MS) {
      throw new ConvexError(`Loans can last up to ${MAX_LOAN_DAYS} days.`);
    }
    // Two days of slack covers neighbors whose local day is behind UTC.
    if (start < Date.now() - 2 * DAY_MS) throw new ConvexError("The start date is in the past.");

    const tool = await ctx.db.get("tools", toolId);
    if (!tool || tool.removed) throw new ConvexError("Tool not found.");
    if (tool.ownerId === user._id) throw new ConvexError("This is your own tool.");
    if (tool.onLoan) throw new ConvexError("This tool is on loan right now.");

    const pending = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", toolId).eq("status", "pending"))
      .take(MAX_PENDING_PER_TOOL);
    if (pending.some((loan) => loan.borrowerId === user._id)) {
      throw new ConvexError("You already have a pending request for this tool.");
    }
    if (pending.length === MAX_PENDING_PER_TOOL) {
      throw new ConvexError("This tool has too many open requests. Try again later.");
    }
    const loanId = await ctx.db.insert("loans", {
      toolId,
      ownerId: tool.ownerId,
      borrowerId: user._id,
      startDate,
      endDate,
      status: "pending",
    });
    await notify(ctx, loanId, "requested");
    return loanId;
  },
});

// ponytail: one approved loan per tool at a time, so no advance bookings.
// Compare date ranges here if neighbors need to queue future loans.
export const respond = mutation({
  args: { loanId: v.id("loans"), approve: v.boolean() },
  handler: async (ctx, { loanId, approve }) => {
    const loan = await ownedLoan(ctx, loanId);
    if (loan.status !== "pending") throw new ConvexError("This request was already answered.");
    if (approve) {
      const tool = await ctx.db.get("tools", loan.toolId);
      if (!tool || tool.removed) throw new ConvexError("Tool not found.");
      if (tool.onLoan) throw new ConvexError("This tool is already on loan.");
      await ctx.db.patch("tools", tool._id, { onLoan: true });
    }
    const status = approve ? "approved" : "declined";
    await ctx.db.patch("loans", loanId, { status });
    await notify(ctx, loanId, status);
    return null;
  },
});

export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  handler: async (ctx, { loanId }) => {
    const loan = await ownedLoan(ctx, loanId);
    if (loan.status !== "approved") throw new ConvexError("Only an active loan can be returned.");
    await ctx.db.patch("loans", loanId, { status: "returned" });
    await ctx.db.patch("tools", loan.toolId, { onLoan: false });
    await notify(ctx, loanId, "returned");
    return null;
  },
});

const pageArgs = { paginationOpts: paginationOptsValidator };

export const listMine = query({
  args: pageArgs,
  handler: async (ctx, { paginationOpts }) => {
    const user = await requireUser(ctx);
    const source = ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", user._id))
      .order("desc");
    return await paged(source, paginationOpts, (loan) => describe(ctx, loan));
  },
});

export const listIncoming = query({
  args: pageArgs,
  handler: async (ctx, { paginationOpts }) => {
    const user = await requireUser(ctx);
    const source = ctx.db
      .query("loans")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .order("desc");
    return await paged(source, paginationOpts, (loan) => describe(ctx, loan));
  },
});

/** Requests the caller still has to answer. Counts up to 100. */
export const waitingCount = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const waiting = await ctx.db
      .query("loans")
      .withIndex("by_owner_status", (q) => q.eq("ownerId", user._id).eq("status", "pending"))
      .take(100);
    return waiting.length;
  },
});

export const listAll = query({
  args: pageArgs,
  handler: async (ctx, { paginationOpts }) => {
    await requireAdmin(ctx);
    const source = ctx.db.query("loans").order("desc");
    return await paged(source, paginationOpts, (loan) => describe(ctx, loan));
  },
});
