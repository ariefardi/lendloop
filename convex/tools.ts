import { paginationOptsValidator, type PaginationOptions } from "convex/server";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { notify } from "./automation";
import { requireMember, requireUser } from "./lib/auth";
import { category, condition } from "./schema";

const fields = { name: v.string(), category, condition, description: v.string() };

function clean<T extends { name: string; description: string }>(input: T): T {
  const name = input.name.trim();
  const description = input.description.trim();
  if (!name || name.length > 80) throw new ConvexError("Name must be 1 to 80 characters.");
  if (description.length > 500) throw new ConvexError("Description must be 500 characters or fewer.");
  return { ...input, name, description };
}

async function activeTool(ctx: QueryCtx | MutationCtx, toolId: Id<"tools">) {
  const tool = await ctx.db.get("tools", toolId);
  if (!tool || tool.removed) throw new ConvexError("Tool not found.");
  return tool;
}

async function withOwner(ctx: QueryCtx, tool: Doc<"tools">, viewerId: Id<"users">) {
  const owner = await ctx.db.get("users", tool.ownerId);
  const { _id, name, category, condition, description, onLoan } = tool;
  return {
    _id, name, category, condition, description, onLoan,
    ownerName: owner?.name ?? "Neighbor",
    trustedLender: owner?.trustedLender ?? false,
    mine: tool.ownerId === viewerId,
  };
}

/** The only query open to signed-out visitors: name and category, nothing else. */
export const listPublic = query({
  args: {},
  handler: async (ctx) => {
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_availability", (q) => q.eq("removed", false).eq("onLoan", false))
      .order("desc")
      .take(100);
    return tools.map(({ name, category }) => ({ name, category }));
  },
});

// The page size comes from the browser, so it is capped here.
const capped = (opts: PaginationOptions) => ({ ...opts, numItems: Math.min(opts.numItems, 100) });

export const list = query({
  args: { category: v.optional(category), paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const wanted = args.category;
    const result = await (wanted
      ? ctx.db
          .query("tools")
          .withIndex("by_category", (q) => q.eq("removed", false).eq("category", wanted))
      : ctx.db
          .query("tools")
          .withIndex("by_removed", (q) => q.eq("removed", false))
    )
      .order("desc")
      .paginate(capped(args.paginationOpts));
    return { ...result, page: await Promise.all(result.page.map((tool) => withOwner(ctx, tool, user._id))) };
  },
});

export const listMine = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, { paginationOpts }) => {
    const user = await requireUser(ctx);
    const result = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id).eq("removed", false))
      .order("desc")
      .paginate(capped(paginationOpts));
    return { ...result, page: await Promise.all(result.page.map((tool) => withOwner(ctx, tool, user._id))) };
  },
});

export const create = mutation({
  args: fields,
  handler: async (ctx, args) => {
    const user = await requireMember(ctx);
    return await ctx.db.insert("tools", {
      ...clean(args),
      ownerId: user._id,
      onLoan: false,
      removed: false,
    });
  },
});

export const update = mutation({
  args: { toolId: v.id("tools"), ...fields },
  handler: async (ctx, { toolId, ...args }) => {
    const user = await requireUser(ctx);
    const tool = await activeTool(ctx, toolId);
    if (tool.ownerId !== user._id) throw new ConvexError("You can only edit your own listings.");
    await ctx.db.patch("tools", toolId, clean(args));
    return null;
  },
});

/** Owners remove their own listing. Admins can remove any, even one on loan. */
export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const user = await requireUser(ctx);
    const tool = await activeTool(ctx, toolId);
    const isAdmin = user.role === "admin";
    if (tool.ownerId !== user._id && !isAdmin) {
      throw new ConvexError("You can only remove your own listings.");
    }
    if (tool.onLoan && !isAdmin) {
      throw new ConvexError("Mark the loan as returned before removing this tool.");
    }
    await ctx.db.patch("tools", toolId, { removed: true });
    // Bounded by MAX_PENDING_PER_TOOL in loans.ts.
    const pending = await ctx.db
      .query("loans")
      .withIndex("by_tool", (q) => q.eq("toolId", toolId).eq("status", "pending"))
      .collect();
    for (const loan of pending) {
      await ctx.db.patch("loans", loan._id, { status: "declined" });
      await notify(ctx, loan._id, "declined");
    }
    return null;
  },
});
