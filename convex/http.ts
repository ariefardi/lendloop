import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { env, httpAction } from "./_generated/server";
import { verify } from "./lib/hmac";

const MAX_AGE_MS = 5 * 60_000;
const json = (body: unknown, status = 200) => Response.json(body, { status });

/**
 * Returns the body of a request signed by n8n, or null. The signature covers the
 * time, path and body, so it cannot be reused later or on the other endpoint.
 */
async function signedBody(request: Request) {
  const secret = env.N8N_TO_CONVEX_SECRET;
  const timestamp = request.headers.get("x-lendloop-timestamp") ?? "";
  const signature = request.headers.get("x-lendloop-signature") ?? "";
  if (!secret || !/^\d{13}$/.test(timestamp)) return null;
  if (Math.abs(Date.now() - Number(timestamp)) > MAX_AGE_MS) return null;
  const body = await request.text();
  const message = `${timestamp}.${new URL(request.url).pathname}.${body}`;
  return (await verify(secret, message, signature)) ? body : null;
}

const http = httpRouter();

http.route({
  path: "/automation/overdue",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    if ((await signedBody(request)) === null) return json({ error: "Invalid signature." }, 401);
    return json({ reminders: await ctx.runMutation(internal.automation.claimReminders, {}) });
  }),
});

http.route({
  path: "/automation/result",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const body = await signedBody(request);
    if (body === null) return json({ error: "Invalid signature." }, 401);
    let data: { eventId?: unknown; status?: unknown; error?: unknown } | null = null;
    try {
      data = JSON.parse(body);
    } catch {
      // Handled by the check below.
    }
    if (typeof data?.eventId !== "string" || (data.status !== "sent" && data.status !== "failed")) {
      return json({ error: "Expected eventId and a status of sent or failed." }, 400);
    }
    const result = await ctx.runMutation(internal.automation.recordResult, {
      eventId: data.eventId,
      status: data.status,
      error: typeof data.error === "string" ? data.error : undefined,
    });
    return json({ result }, result === "unknown" ? 404 : 200);
  }),
});

export default http;
