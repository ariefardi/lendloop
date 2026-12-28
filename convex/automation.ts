import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  env,
  internalAction,
  internalMutation,
  internalQuery,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { sign } from "./lib/hmac";

const MAX_ATTEMPTS = 5;
const FIRST_RETRY_MS = 10_000;
const RESULT_TIMEOUT_MS = 30 * 60_000;

/**
 * Records a notification and schedules its delivery. Both commit together with
 * the loan change, so a notification is never lost or sent for a rolled-back change.
 */
export async function notify(
  ctx: MutationCtx,
  loanId: Id<"loans">,
  event: "requested" | "approved" | "declined" | "returned",
) {
  const eventId = await ctx.db.insert("automations", {
    loanId,
    event,
    status: "queued",
    attempts: 0,
    updatedAt: Date.now(),
  });
  await ctx.scheduler.runAfter(0, internal.automation.deliver, { eventId });
}

/** What members see on a loan. No email addresses and no error details. */
export async function recentActivity(ctx: QueryCtx, loanId: Id<"loans">) {
  const rows = await ctx.db
    .query("automations")
    .withIndex("by_loan", (q) => q.eq("loanId", loanId))
    .order("desc")
    .take(3);
  return rows.map(({ _id, event, status, updatedAt }) => ({ _id, event, status, updatedAt }));
}

async function finish(ctx: MutationCtx, eventId: Id<"automations">, change: Partial<Doc<"automations">>) {
  await ctx.db.patch("automations", eventId, { ...change, updatedAt: Date.now() });
}

/** Only the fields the message needs. The other person's email is never included. */
export const payload = internalQuery({
  args: { eventId: v.id("automations") },
  handler: async (ctx, { eventId }) => {
    const row = await ctx.db.get("automations", eventId);
    const loan = row && (await ctx.db.get("loans", row.loanId));
    if (!row || !loan || row.status !== "queued") return null;
    const toOwner = row.event === "requested";
    const [tool, recipient, other] = await Promise.all([
      ctx.db.get("tools", loan.toolId),
      ctx.db.get("users", toOwner ? loan.ownerId : loan.borrowerId),
      ctx.db.get("users", toOwner ? loan.borrowerId : loan.ownerId),
    ]);
    return {
      eventId,
      event: row.event,
      recipientName: recipient?.name ?? "Neighbor",
      recipientEmail: recipient?.email ?? null,
      otherName: other?.name ?? "Neighbor",
      toolName: tool?.name ?? "a tool",
      startDate: loan.startDate,
      endDate: loan.endDate,
    };
  },
});

export const deliver = internalAction({
  args: { eventId: v.id("automations") },
  handler: async (ctx, { eventId }) => {
    const event = await ctx.runQuery(internal.automation.payload, { eventId });
    if (!event) return null;
    const url = env.N8N_WEBHOOK_URL;
    const secret = env.CONVEX_TO_N8N_SECRET;
    const permanent = !url || !secret
      ? "n8n is not configured."
      : event.recipientEmail === null
        ? "The recipient has no email address."
        : null;
    if (permanent || !url || !secret) {
      await ctx.runMutation(internal.automation.attemptFailed, { eventId, error: permanent!, retry: false });
      return null;
    }

    // sentAt is inside the signed body, so an old request cannot be replayed later.
    const body = JSON.stringify({ ...event, sentAt: Date.now() });
    let error: string | null = null;
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-LendLoop-Signature": await sign(secret, body) },
        body,
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) error = `n8n answered ${response.status}.`;
    } catch {
      error = "n8n could not be reached.";
    }
    if (error) await ctx.runMutation(internal.automation.attemptFailed, { eventId, error, retry: true });
    else await ctx.runMutation(internal.automation.accepted, { eventId });
    return null;
  },
});

/** n8n has the event. It reports "sent" or "failed" once the message goes out. */
export const accepted = internalMutation({
  args: { eventId: v.id("automations") },
  handler: async (ctx, { eventId }) => {
    const row = await ctx.db.get("automations", eventId);
    // n8n may already have reported the result.
    if (row?.status !== "queued") return null;
    await finish(ctx, eventId, { status: "accepted", attempts: row.attempts + 1 });
    await ctx.scheduler.runAfter(RESULT_TIMEOUT_MS, internal.automation.expire, { eventId });
    return null;
  },
});

/**
 * Marks an event as failed when n8n took it but never reported back, for example
 * because it stopped halfway. A late "sent" still replaces this in recordResult.
 */
export const expire = internalMutation({
  args: { eventId: v.id("automations") },
  handler: async (ctx, { eventId }) => {
    const row = await ctx.db.get("automations", eventId);
    if (row?.status !== "queued" && row?.status !== "accepted") return null;
    await finish(ctx, eventId, { status: "failed", error: "n8n did not report a result." });
    return null;
  },
});

export const attemptFailed = internalMutation({
  args: { eventId: v.id("automations"), error: v.string(), retry: v.boolean() },
  handler: async (ctx, { eventId, error, retry }) => {
    const row = await ctx.db.get("automations", eventId);
    if (row?.status !== "queued") return null;
    const attempts = row.attempts + 1;
    if (retry && attempts < MAX_ATTEMPTS) {
      await finish(ctx, eventId, { attempts, error });
      // 10 seconds, 40 seconds, about 3 minutes, about 11 minutes.
      await ctx.scheduler.runAfter(FIRST_RETRY_MS * 4 ** (attempts - 1), internal.automation.deliver, { eventId });
    } else {
      await finish(ctx, eventId, { attempts, error, status: "failed" });
    }
    return null;
  },
});

/**
 * Overdue loans that still need a reminder today. Creates one row per loan per
 * day, so calling this again returns the same event ids instead of new reminders.
 */
// ponytail: handles the 100 longest overdue loans, paginate if a neighborhood has more.
export const claimReminders = internalMutation({
  args: {},
  handler: async (ctx) => {
    const today = new Date().toISOString().slice(0, 10);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_status", (q) => q.eq("status", "approved").lt("endDate", today))
      .take(100);
    const reminders = [];
    for (const loan of loans) {
      const existing = await ctx.db
        .query("automations")
        .withIndex("by_reminder", (q) => q.eq("loanId", loan._id).eq("reminderDay", today))
        .unique();
      if (existing?.status === "sent") continue;
      let eventId = existing?._id;
      if (!eventId) {
        eventId = await ctx.db.insert("automations", {
          loanId: loan._id,
          event: "reminder",
          reminderDay: today,
          status: "queued",
          attempts: 0,
          updatedAt: Date.now(),
        });
        await ctx.scheduler.runAfter(RESULT_TIMEOUT_MS, internal.automation.expire, { eventId });
      }
      const [tool, borrower] = await Promise.all([
        ctx.db.get("tools", loan.toolId),
        ctx.db.get("users", loan.borrowerId),
      ]);
      if (!borrower?.email) {
        await finish(ctx, eventId, { status: "failed", error: "The recipient has no email address." });
        continue;
      }
      reminders.push({
        eventId,
        recipientName: borrower.name,
        recipientEmail: borrower.email,
        toolName: tool?.name ?? "a tool",
        endDate: loan.endDate,
      });
    }
    return reminders;
  },
});

/** Idempotent write-back from n8n: once an event is "sent", repeats change nothing. */
export const recordResult = internalMutation({
  args: {
    eventId: v.string(),
    status: v.union(v.literal("sent"), v.literal("failed")),
    error: v.optional(v.string()),
  },
  handler: async (ctx, { eventId, status, error }) => {
    const id = ctx.db.normalizeId("automations", eventId);
    const row = id && (await ctx.db.get("automations", id));
    if (!row) return "unknown" as const;
    if (row.status === "sent" || row.status === status) return "duplicate" as const;
    await finish(ctx, row._id, { status, error: error?.slice(0, 200) });
    return "recorded" as const;
  },
});
