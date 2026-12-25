/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const drill = { name: "Drill", category: "power tools", condition: "good", description: "18V" } as const;
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

// Keeps scheduled notifications from running after a test ends.
beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

async function setup() {
  const t = convexTest(schema, modules);
  const join = async (name: string) => {
    const user = t.withIdentity({ name, email: `${name}@example.com`, tokenIdentifier: `test|${name}` });
    await user.mutation(api.users.ensure, {});
    return user;
  };
  const [owner, borrower, stranger, admin] = [
    await join("owner"), await join("borrower"), await join("stranger"), await join("admin"),
  ];
  const adminRow = await admin.query(api.users.me, {});
  await t.mutation(internal.users.setRole, { userId: adminRow!._id, role: "admin" });
  const toolId = await owner.mutation(api.tools.create, drill);
  const dates = { toolId, startDate: day(0), endDate: day(3) };
  return { t, owner, borrower, stranger, admin, toolId, dates };
}

test("visitors see only name and category, and can do nothing else", async () => {
  const { t, dates } = await setup();
  expect(await t.query(api.tools.listPublic, {})).toEqual([{ name: "Drill", category: "power tools" }]);
  await expect(t.query(api.tools.list, {})).rejects.toThrow("sign in");
  await expect(t.mutation(api.tools.create, drill)).rejects.toThrow("sign in");
  await expect(t.mutation(api.loans.request, dates)).rejects.toThrow("sign in");
});

test("signed-in lists never include emails", async () => {
  const { borrower, admin } = await setup();
  const seen = [await borrower.query(api.tools.list, {}), await admin.query(api.users.list, {})];
  expect(JSON.stringify(seen)).not.toContain("@example.com");
});

test("users change only their own listings, admins can remove any", async () => {
  const { stranger, admin, toolId } = await setup();
  await expect(stranger.mutation(api.tools.update, { toolId, ...drill })).rejects.toThrow("your own");
  await expect(stranger.mutation(api.tools.remove, { toolId })).rejects.toThrow("your own");
  await expect(admin.mutation(api.tools.update, { toolId, ...drill })).rejects.toThrow("your own");
  await admin.mutation(api.tools.remove, { toolId });
  expect(await stranger.query(api.tools.list, {})).toEqual([]);
});

test("only the tool's owner answers a request or marks it returned", async () => {
  const { t, owner, borrower, stranger, admin, dates } = await setup();
  const loanId = await borrower.mutation(api.loans.request, dates);
  for (const other of [borrower, stranger, admin]) {
    await expect(other.mutation(api.loans.respond, { loanId, approve: true })).rejects.toThrow("not found");
  }
  await owner.mutation(api.loans.respond, { loanId, approve: true });
  expect(await t.query(api.tools.listPublic, {})).toEqual([]);
  await expect(stranger.mutation(api.loans.request, dates)).rejects.toThrow("on loan");
  await expect(owner.mutation(api.tools.remove, { toolId: dates.toolId })).rejects.toThrow("returned");
  await expect(borrower.mutation(api.loans.markReturned, { loanId })).rejects.toThrow("not found");
  await owner.mutation(api.loans.markReturned, { loanId });
  expect(await t.query(api.tools.listPublic, {})).toHaveLength(1);
});

test("a tool cannot be lent twice", async () => {
  const { owner, borrower, stranger, dates } = await setup();
  const first = await borrower.mutation(api.loans.request, dates);
  const second = await stranger.mutation(api.loans.request, dates);
  await owner.mutation(api.loans.respond, { loanId: first, approve: true });
  await expect(owner.mutation(api.loans.respond, { loanId: second, approve: true })).rejects.toThrow("already on loan");
  await expect(owner.mutation(api.loans.respond, { loanId: first, approve: false })).rejects.toThrow("already answered");
});

test("bad requests are rejected", async () => {
  const { owner, borrower, dates } = await setup();
  const ask = (change: object) => borrower.mutation(api.loans.request, { ...dates, ...change });
  await expect(ask({ endDate: day(-1) })).rejects.toThrow("on or after");
  await expect(ask({ startDate: "2026-02-30" })).rejects.toThrow("valid dates");
  await expect(ask({ startDate: day(-10) })).rejects.toThrow("past");
  await expect(ask({ endDate: day(200) })).rejects.toThrow("90 days");
  await expect(owner.mutation(api.loans.request, dates)).rejects.toThrow("your own tool");
  await ask({});
  await expect(ask({})).rejects.toThrow("already have a pending");
});

test("loan lists and admin views stay private", async () => {
  const { borrower, stranger, admin, owner, dates } = await setup();
  await borrower.mutation(api.loans.request, dates);
  expect(await stranger.query(api.loans.listMine, {})).toEqual([]);
  expect(await stranger.query(api.loans.listIncoming, {})).toEqual([]);
  expect(await owner.query(api.loans.listIncoming, {})).toHaveLength(1);
  expect(await admin.query(api.loans.listAll, {})).toHaveLength(1);
  await expect(stranger.query(api.loans.listAll, {})).rejects.toThrow("Admins only");
  await expect(stranger.query(api.users.list, {})).rejects.toThrow("Admins only");
  const me = await stranger.query(api.users.me, {});
  await expect(
    stranger.mutation(api.users.setTrustedLender, { userId: me!._id, trusted: true }),
  ).rejects.toThrow("Admins only");
});

test("sample data runs once and keeps tools and loans in step", async () => {
  const { t, owner } = await setup();
  const me = await owner.query(api.users.me, {});
  await t.mutation(internal.seed.demo, { userId: me!._id });
  await t.mutation(internal.seed.demo, { userId: me!._id });
  await t.run(async (ctx) => {
    const tools = await ctx.db.query("tools").collect();
    const active = (await ctx.db.query("loans").collect()).filter((loan) => loan.status === "approved");
    expect(tools).toHaveLength(11);
    expect(tools.filter((tool) => tool.onLoan).map((tool) => tool._id).sort()).toEqual(
      active.map((loan) => loan.toolId).sort(),
    );
  });
});
