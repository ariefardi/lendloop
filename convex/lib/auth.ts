import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/** The signed-in user's row, or null when signed out or not yet registered. */
export async function currentUser(ctx: QueryCtx | MutationCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return await ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
    .unique();
}

export async function requireUser(ctx: QueryCtx | MutationCtx) {
  const user = await currentUser(ctx);
  if (!user) throw new ConvexError("Please sign in first.");
  return user;
}

/** Admins only moderate. To lend or borrow, they use a separate account. */
export async function requireMember(ctx: QueryCtx | MutationCtx) {
  const user = await requireUser(ctx);
  if (user.role === "admin") throw new ConvexError("Admin accounts cannot lend or borrow.");
  return user;
}

export async function requireAdmin(ctx: QueryCtx | MutationCtx) {
  const user = await requireUser(ctx);
  if (user.role !== "admin") throw new ConvexError("Admins only.");
  return user;
}
