import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const category = v.union(
  v.literal("power tools"),
  v.literal("garden"),
  v.literal("kitchen"),
  v.literal("camping"),
  v.literal("other"),
);

export const condition = v.union(
  v.literal("like new"),
  v.literal("good"),
  v.literal("worn"),
);

export const loanStatus = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("declined"),
  v.literal("returned"),
);

export default defineSchema({
  users: defineTable({
    tokenIdentifier: v.string(),
    name: v.string(),
    // Kept only so reminders can reach the user. Never returned to clients.
    email: v.optional(v.string()),
    role: v.union(v.literal("admin"), v.literal("user")),
    trustedLender: v.boolean(),
  }).index("by_token", ["tokenIdentifier"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category,
    condition,
    description: v.string(),
    onLoan: v.boolean(),
    // Soft delete, so past loans keep their tool.
    removed: v.boolean(),
  })
    .index("by_owner", ["ownerId", "removed"])
    .index("by_removed", ["removed"])
    .index("by_category", ["removed", "category"])
    .index("by_availability", ["removed", "onLoan"]),

  loans: defineTable({
    toolId: v.id("tools"),
    ownerId: v.id("users"),
    borrowerId: v.id("users"),
    // Calendar days as YYYY-MM-DD, so they sort and compare as text.
    startDate: v.string(),
    endDate: v.string(),
    status: loanStatus,
  })
    .index("by_tool", ["toolId", "status"])
    .index("by_owner", ["ownerId"])
    .index("by_owner_status", ["ownerId", "status"])
    .index("by_borrower", ["borrowerId"])
    .index("by_status", ["status", "endDate"]),

  // One row per message that n8n sends, with its delivery state.
  automations: defineTable({
    loanId: v.id("loans"),
    event: v.union(
      v.literal("requested"),
      v.literal("approved"),
      v.literal("declined"),
      v.literal("returned"),
      v.literal("reminder"),
    ),
    // queued: waiting for n8n. accepted: n8n has it. sent and failed: final result.
    status: v.union(v.literal("queued"), v.literal("accepted"), v.literal("sent"), v.literal("failed")),
    attempts: v.number(),
    error: v.optional(v.string()),
    // Reminders only: the day it belongs to, which allows one per loan per day.
    reminderDay: v.optional(v.string()),
    updatedAt: v.number(),
  })
    .index("by_loan", ["loanId"])
    .index("by_reminder", ["loanId", "reminderDay"]),
});
