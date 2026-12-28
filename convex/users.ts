import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx } from "./_generated/server";
import { currentUser, requireAdmin } from "./lib/auth";

/** Creates or refreshes the caller's row from the verified Clerk token. */
export const ensure = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError("Please sign in first.");
    const profile = { name: identity.name?.trim() || "Neighbor", email: identity.email };
    const existing = await currentUser(ctx);
    if (existing) {
      if (existing.name !== profile.name || existing.email !== profile.email) {
        await ctx.db.patch("users", existing._id, profile);
      }
      return null;
    }
    await ctx.db.insert("users", {
      ...profile,
      tokenIdentifier: identity.tokenIdentifier,
      role: "user",
      trustedLender: false,
    });
    return null;
  },
});

export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    return user && { _id: user._id, name: user.name, role: user.role };
  },
});

/** Members only: admins are not lenders, so they are left out. */
export const list = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const users = await ctx.db.query("users").order("desc").take(200);
    return users.filter((user) => user.role === "user").map(({ _id, name, role, trustedLender }) => ({ _id, name, role, trustedLender }));
  },
});

export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, { userId, trusted }) => {
    await requireAdmin(ctx);
    if (!(await ctx.db.get("users", userId))) throw new ConvexError("User not found.");
    await ctx.db.patch("users", userId, { trustedLender: trusted });
    return null;
  },
});

async function isTrading(ctx: MutationCtx, userId: Id<"users">) {
  const listing = await ctx.db
    .query("tools")
    .withIndex("by_owner", (q) => q.eq("ownerId", userId).eq("removed", false))
    .first();
  if (listing) return true;
  const loans = [
    ...(await ctx.db.query("loans").withIndex("by_owner", (q) => q.eq("ownerId", userId)).collect()),
    ...(await ctx.db.query("loans").withIndex("by_borrower", (q) => q.eq("borrowerId", userId)).collect()),
  ];
  return loans.some((loan) => loan.status === "pending" || loan.status === "approved");
}

/**
 * Internal, so no client can call it. Run it from the CLI:
 * npx convex run users:setRole '{"userId":"...","role":"admin"}'
 * An account with listings or open loans cannot become an admin, because its
 * neighbors would be left with loans that nobody can manage.
 */
export const setRole = internalMutation({
  args: { userId: v.id("users"), role: v.union(v.literal("admin"), v.literal("user")) },
  handler: async (ctx, { userId, role }) => {
    if (role === "admin" && (await isTrading(ctx, userId))) {
      throw new ConvexError("This account has listings or open loans. Use a separate account for the admin.");
    }
    await ctx.db.patch("users", userId, { role });
    return null;
  },
});
