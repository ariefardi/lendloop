import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation } from "./_generated/server";

const day = (offset: number) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

/**
 * Sample neighbors, tools and loans for a development deployment. Internal, so
 * only the CLI can run it. Pass your member account's id to get listings and requests too:
 * npx convex run seed:demo '{"userId":"..."}'
 */
export const demo = internalMutation({
  args: { userId: v.optional(v.id("users")) },
  handler: async (ctx, { userId }) => {
    const seeded = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("tokenIdentifier", "demo|sari"))
      .unique();
    if (seeded) return "Sample data is already there.";
    if (userId) {
      const user = await ctx.db.get("users", userId);
      if (!user) throw new ConvexError("User not found.");
      if (user.role === "admin") throw new ConvexError("Admin accounts cannot lend or borrow. Use a member account.");
    }

    // No Clerk account can hold a demo| token, so nobody can sign in as these.
    const neighbor = (key: string, name: string, trustedLender = false) =>
      ctx.db.insert("users", {
        tokenIdentifier: `demo|${key}`,
        name,
        email: `${key}@example.com`,
        role: "user",
        trustedLender,
      });
    const sari = await neighbor("sari", "Sari Wulandari", true);
    const budi = await neighbor("budi", "Budi Santoso");
    const maya = await neighbor("maya", "Maya Putri");

    const tool = (
      ownerId: Id<"users">,
      name: string,
      category: "power tools" | "garden" | "kitchen" | "camping" | "other",
      condition: "like new" | "good" | "worn",
      description: string,
      onLoan = false,
    ) => ctx.db.insert("tools", { ownerId, name, category, condition, description, onLoan, removed: false });

    const loan = (
      toolId: Id<"tools">,
      ownerId: Id<"users">,
      borrowerId: Id<"users">,
      from: number,
      to: number,
      status: "pending" | "approved" | "declined" | "returned",
    ) => ctx.db.insert("loans", { toolId, ownerId, borrowerId, startDate: day(from), endDate: day(to), status });

    const drill = await tool(sari, "Cordless drill", "power tools", "like new", "18V with two batteries and a bit set.");
    const mower = await tool(sari, "Lawn mower", "garden", "good", "Electric. Bring your own extension cord.", true);
    const mixer = await tool(sari, "Stand mixer", "kitchen", "good", "Five litre bowl, dough hook included.");
    const tent = await tool(budi, "Four-person tent", "camping", "good", "Waterproof, with pegs and a ground sheet.", true);
    await tool(budi, "Hedge trimmer", "garden", "worn", "Blades sharpened this year. Heavy, so take breaks.");
    await tool(maya, "Camping stove", "camping", "like new", "Single burner. Gas canister not included.");
    await tool(maya, "Socket set", "other", "good", "Metric, 8 to 24 mm.");

    await loan(mower, sari, maya, -9, -3, "approved"); // overdue
    await loan(mixer, sari, budi, -20, -17, "returned");

    if (!userId) {
      await loan(tent, budi, sari, -1, 4, "approved");
      return "Sample data added.";
    }
    await loan(tent, budi, userId, -6, -1, "approved"); // overdue, borrowed by you
    await loan(drill, sari, userId, 2, 4, "pending");
    const sander = await tool(userId, "Orbital sander", "power tools", "good", "Comes with a few sheets of 120 grit.");
    const pot = await tool(userId, "Stock pot, 12 litre", "kitchen", "good", "Big enough for a street party.", true);
    const ladder = await tool(userId, "Folding ladder", "other", "worn", "Three metres. Scratched but steady.");
    await loan(sander, userId, maya, 1, 3, "pending");
    await loan(ladder, userId, budi, 3, 5, "pending");
    await loan(pot, userId, sari, -2, 5, "approved");
    return "Sample data added, including listings and requests for you.";
  },
});
