/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { sign, verify } from "./lib/hmac";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("N8N_WEBHOOK_URL", "https://n8n.test/webhook/loan");
  vi.stubEnv("CONVEX_TO_N8N_SECRET", "outgoing");
  vi.stubEnv("N8N_TO_CONVEX_SECRET", "incoming");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function setup() {
  const t = convexTest(schema, modules);
  const join = async (name: string) => {
    const user = t.withIdentity({ name, email: `${name}@example.com`, tokenIdentifier: `test|${name}` });
    await user.mutation(api.users.ensure, {});
    return user;
  };
  const owner = await join("owner");
  const borrower = await join("borrower");
  const toolId = await owner.mutation(api.tools.create, {
    name: "Drill", category: "power tools", condition: "good", description: "",
  });
  const request = () =>
    borrower.mutation(api.loans.request, { toolId, startDate: day(0), endDate: day(1) });
  const rows = () => t.run((ctx) => ctx.db.query("automations").collect());
  const drain = () => t.finishAllScheduledFunctions(vi.runAllTimers);
  const post = async (path: string, body: string, change: { secret?: string; at?: number; signedPath?: string } = {}) => {
    const at = change.at ?? Date.now();
    return await t.fetch(path, {
      method: "POST",
      body,
      headers: {
        "x-lendloop-timestamp": String(at),
        "x-lendloop-signature": await sign(change.secret ?? "incoming", `${at}.${change.signedPath ?? path}.${body}`),
      },
    });
  };
  return { t, owner, borrower, request, rows, drain, post };
}

test("a request sends one signed event with only the needed fields", async () => {
  const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(
    async () => new Response(null, { status: 202 }),
  );
  vi.stubGlobal("fetch", fetchMock);
  const { request, rows, drain } = await setup();
  await request();
  await drain();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const init = fetchMock.mock.calls[0][1];
  const body = init.body as string;
  const signature = (init.headers as Record<string, string>)["X-LendLoop-Signature"];
  expect(await verify("outgoing", body, signature)).toBe(true);
  expect(Object.keys(JSON.parse(body)).sort()).toEqual([
    "endDate", "event", "eventId", "otherName", "recipientEmail", "recipientName", "sentAt", "startDate", "toolName",
  ]);
  expect(JSON.parse(body).recipientEmail).toBe("owner@example.com");
  expect(body).not.toContain("borrower@example.com");
  expect(await rows()).toMatchObject([{ status: "accepted", attempts: 1 }]);
});

test("delivery retries, then shows as failed", async () => {
  const fetchMock = vi.fn(async () => new Response(null, { status: 503 }));
  vi.stubGlobal("fetch", fetchMock);
  const { borrower, request, rows, drain } = await setup();
  await request();
  await drain();
  expect(fetchMock).toHaveBeenCalledTimes(5);
  expect(await rows()).toMatchObject([{ status: "failed", attempts: 5, error: "n8n answered 503." }]);
  const [loan] = await borrower.query(api.loans.listMine, {});
  expect(loan.activity).toMatchObject([{ event: "requested", status: "failed" }]);
  expect(JSON.stringify(loan)).not.toContain("503");
});

test("endpoints reject bad, old and reused signatures", async () => {
  const { t, post } = await setup();
  expect((await t.fetch("/automation/overdue", { method: "POST" })).status).toBe(401);
  expect((await post("/automation/overdue", "", { secret: "wrong" })).status).toBe(401);
  expect((await post("/automation/overdue", "", { at: Date.now() - 6 * 60_000 })).status).toBe(401);
  expect((await post("/automation/overdue", "", { signedPath: "/automation/result" })).status).toBe(401);
  expect((await post("/automation/result", "{}")).status).toBe(400);
  expect((await post("/automation/result", '{"eventId":"nope","status":"sent"}')).status).toBe(404);
  expect((await post("/automation/overdue", "")).status).toBe(200);
});

test("one reminder per loan per day, however often n8n repeats itself", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 202 })));
  const { t, owner, request, rows, drain, post } = await setup();
  const loanId = await request();
  await owner.mutation(api.loans.respond, { loanId, approve: true });
  await drain();
  const claim = async () => (await (await post("/automation/overdue", "")).json()).reminders;
  expect(await claim()).toEqual([]);

  await t.run((ctx) => ctx.db.patch("loans", loanId, { startDate: day(-3), endDate: day(-1) }));
  const [first] = await claim();
  const [again] = await claim();
  expect(first).toMatchObject({ recipientEmail: "borrower@example.com", toolName: "Drill" });
  expect(again.eventId).toBe(first.eventId);

  const report = async (status: string) =>
    (await (await post("/automation/result", JSON.stringify({ eventId: first.eventId, status }))).json()).result;
  expect(await report("failed")).toBe("recorded");
  expect(await claim()).toHaveLength(1);
  expect(await report("sent")).toBe("recorded");
  expect(await report("sent")).toBe("duplicate");
  expect(await report("failed")).toBe("duplicate");
  expect(await claim()).toEqual([]);
  expect((await rows()).filter((row) => row.event === "reminder")).toHaveLength(1);

  vi.setSystemTime(Date.now() + 86_400_000);
  expect(await claim()).toHaveLength(1);
});
