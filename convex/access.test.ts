/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const drill = { name: "Drill", category: "power tools", condition: "good", description: "18V" } as const;
const first = (numItems = 100) => ({ paginationOpts: { numItems, cursor: null as string | null } });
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
  await expect(t.query(api.tools.list, first())).rejects.toThrow("sign in");
  await expect(t.mutation(api.tools.create, drill)).rejects.toThrow("sign in");
  await expect(t.mutation(api.loans.request, dates)).rejects.toThrow("sign in");
});

test("signed-in lists never include emails", async () => {
  const { borrower, admin } = await setup();
  const seen = [await borrower.query(api.tools.list, first()), await admin.query(api.users.list, {})];
  expect(JSON.stringify(seen)).not.toContain("@example.com");
});

test("users change only their own listings, admins can remove any", async () => {
  const { stranger, admin, toolId } = await setup();
  await expect(stranger.mutation(api.tools.update, { toolId, ...drill })).rejects.toThrow("your own");
  await expect(stranger.mutation(api.tools.remove, { toolId })).rejects.toThrow("your own");
  await expect(admin.mutation(api.tools.update, { toolId, ...drill })).rejects.toThrow("your own");
  await admin.mutation(api.tools.remove, { toolId });
  expect((await stranger.query(api.tools.list, first())).page).toEqual([]);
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
  expect((await stranger.query(api.loans.listMine, first())).page).toEqual([]);
  expect((await stranger.query(api.loans.listIncoming, first())).page).toEqual([]);
  expect((await owner.query(api.loans.listIncoming, first())).page).toHaveLength(1);
  expect((await admin.query(api.loans.listAll, first())).page).toHaveLength(1);
  await expect(stranger.query(api.loans.listAll, first())).rejects.toThrow("Admins only");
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

test("owners edit their own listing, and bad text is rejected", async () => {
  const { owner, toolId } = await setup();
  await owner.mutation(api.tools.update, { toolId, ...drill, name: "  Hammer drill  ", condition: "worn" });
  expect((await owner.query(api.tools.listMine, first())).page).toMatchObject([{ name: "Hammer drill", condition: "worn", mine: true }]);
  for (const name of ["   ", "x".repeat(81)]) {
    await expect(owner.mutation(api.tools.create, { ...drill, name })).rejects.toThrow("1 to 80");
  }
  await expect(owner.mutation(api.tools.create, { ...drill, description: "x".repeat(501) })).rejects.toThrow("500");
});

test("the category filter returns only that category", async () => {
  const { owner, borrower } = await setup();
  await owner.mutation(api.tools.create, { ...drill, name: "Tent", category: "camping" });
  expect((await borrower.query(api.tools.list, first())).page).toHaveLength(2);
  expect((await borrower.query(api.tools.list, { ...first(), category: "camping" })).page).toMatchObject([{ name: "Tent" }]);
  expect((await borrower.query(api.tools.list, { ...first(), category: "garden" })).page).toEqual([]);
});

test("the Trusted Lender badge follows the admin's choice", async () => {
  const { owner, borrower, admin } = await setup();
  const userId = (await owner.query(api.users.me, {}))!._id;
  for (const trusted of [true, false]) {
    await admin.mutation(api.users.setTrustedLender, { userId, trusted });
    expect((await borrower.query(api.tools.list, first())).page).toMatchObject([{ trustedLender: trusted }]);
  }
});

test("a declined tool stays available and can be requested again", async () => {
  const { t, owner, borrower, dates } = await setup();
  const loanId = await borrower.mutation(api.loans.request, dates);
  await expect(owner.mutation(api.loans.markReturned, { loanId })).rejects.toThrow("active loan");
  await owner.mutation(api.loans.respond, { loanId, approve: false });
  expect(await t.query(api.tools.listPublic, {})).toHaveLength(1);
  await borrower.mutation(api.loans.request, dates);
  expect((await borrower.query(api.loans.listMine, first())).page.map((loan) => loan.status)).toEqual(["pending", "declined"]);
});

test("removing a tool declines its open requests and keeps loan history", async () => {
  const { owner, borrower, stranger, dates, toolId } = await setup();
  await borrower.mutation(api.loans.request, dates);
  await owner.mutation(api.tools.remove, { toolId });
  expect((await borrower.query(api.loans.listMine, first())).page).toMatchObject([
    { toolName: "Drill", status: "declined", activity: [{ event: "declined" }, { event: "requested" }] },
  ]);
  await expect(stranger.mutation(api.loans.request, dates)).rejects.toThrow("Tool not found");
});

test("a loan can still be returned after an admin removes its tool", async () => {
  const { t, owner, borrower, admin, dates, toolId } = await setup();
  const loanId = await borrower.mutation(api.loans.request, dates);
  await owner.mutation(api.loans.respond, { loanId, approve: true });
  await admin.mutation(api.tools.remove, { toolId });
  await owner.mutation(api.loans.markReturned, { loanId });
  expect((await borrower.query(api.loans.listMine, first())).page).toMatchObject([{ status: "returned" }]);
  expect(await t.query(api.tools.listPublic, {})).toEqual([]);
});

test("signing in again refreshes the name without a second user or a role change", async () => {
  const { t, admin } = await setup();
  const renamed = t.withIdentity({ name: "New name", email: "new@example.com", tokenIdentifier: "test|admin" });
  await renamed.mutation(api.users.ensure, {});
  expect(await admin.query(api.users.me, {})).toMatchObject({ name: "New name", role: "admin" });
  expect(await t.run((ctx) => ctx.db.query("users").collect())).toHaveLength(4);
});

test("admins moderate but cannot lend or borrow", async () => {
  const { t, owner, admin, borrower, stranger, dates } = await setup();
  await expect(admin.mutation(api.tools.create, drill)).rejects.toThrow("cannot lend or borrow");
  await expect(admin.mutation(api.loans.request, dates)).rejects.toThrow("cannot lend or borrow");
  const members = await admin.query(api.users.list, {});
  expect(members.map((user) => user.name).sort()).toEqual(["borrower", "owner", "stranger"]);
  const adminId = (await admin.query(api.users.me, {}))!._id;
  await expect(t.mutation(internal.seed.demo, { userId: adminId })).rejects.toThrow("member account");

  const promote = async (user: typeof owner) =>
    t.mutation(internal.users.setRole, { userId: (await user.query(api.users.me, {}))!._id, role: "admin" });
  await borrower.mutation(api.loans.request, dates);
  await expect(promote(owner)).rejects.toThrow("separate account");
  await expect(promote(borrower)).rejects.toThrow("separate account");
  await promote(stranger);
});

test("tool pages cover every listing once, and one page is never huge", async () => {
  const { owner, borrower } = await setup();
  for (let index = 0; index < 120; index++) await owner.mutation(api.tools.create, { ...drill, name: `Tool ${index}` });
  const one = await borrower.query(api.tools.list, first(80));
  const two = await borrower.query(api.tools.list, { paginationOpts: { numItems: 80, cursor: one.continueCursor } });
  expect([one.page.length, two.page.length, two.isDone]).toEqual([80, 41, true]);
  expect(new Set([...one.page, ...two.page].map((tool) => tool._id)).size).toBe(121);
  expect((await owner.query(api.tools.listMine, first(5000))).page).toHaveLength(100);
});

test("the waiting count covers only the owner's unanswered requests", async () => {
  const { owner, borrower, stranger, dates } = await setup();
  const loanId = await borrower.mutation(api.loans.request, dates);
  await stranger.mutation(api.loans.request, dates);
  expect(await owner.query(api.loans.waitingCount, {})).toBe(2);
  expect(await borrower.query(api.loans.waitingCount, {})).toBe(0);
  await owner.mutation(api.loans.respond, { loanId, approve: false });
  expect(await owner.query(api.loans.waitingCount, {})).toBe(1);
});

test("a page range from the browser cannot exceed the cap", async () => {
  const { owner, borrower } = await setup();
  for (let index = 0; index < 120; index++) await owner.mutation(api.tools.create, { ...drill, name: `Tool ${index}` });
  const one = await borrower.query(api.tools.list, first(80));
  const two = await borrower.query(api.tools.list, { paginationOpts: { numItems: 80, cursor: one.continueCursor } });
  const range = (endCursor: string) => ({ paginationOpts: { numItems: 1, cursor: null, endCursor } });
  expect((await borrower.query(api.tools.list, range(one.continueCursor))).page).toHaveLength(80);
  await expect(borrower.query(api.tools.list, range(two.continueCursor))).rejects.toThrow("too large");
});
