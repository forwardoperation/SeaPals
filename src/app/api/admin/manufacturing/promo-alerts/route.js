import { authenticated, mutationOriginAllowed, uuid } from "@/lib/manufacturing/integration.mjs";
import { body, json, promoService } from "@/lib/manufacturing/server";

export const runtime = "nodejs";
const authorized = request => authenticated(request, process.env, "operator") && mutationOriginAllowed(request);

export async function GET(request) {
  if (!authorized(request)) return json({ error: "Unauthorized." }, 401);
  const pageText = new URL(request.url).searchParams.get("page") ?? "1";
  if (!/^[1-9]\d{0,5}$/.test(pageText)) return json({ error: "Invalid promo alert page." }, 400);
  try {
    return json(await promoService().alerts(Number(pageText)));
  } catch {
    return json({ error: "Could not load promo print alerts." }, 503);
  }
}

export async function POST(request) {
  if (!authorized(request)) return json({ error: "Unauthorized." }, 401);
  let input;
  try { input = await body(request); } catch { return json({ error: "Invalid promo print request." }, 400); }
  if (!uuid(input?.jobId) || !["order", "manual"].includes(input.kind) || !["confirm", "reprint"].includes(input.action) ||
      typeof input.expectedUpdatedAt !== "string" || !Number.isFinite(Date.parse(input.expectedUpdatedAt)))
    return json({ error: "Choose a promo job and its current print status." }, 400);
  try {
    const job = await promoService().reviewAlert(input.jobId, input.action, input.expectedUpdatedAt, input.kind);
    return json({ job: { status: job.status, updated_at: job.updated_at } });
  } catch (error) {
    return json({ error: error.status === 409 ? error.message : "Could not update the promo job." }, error.status || 503);
  }
}
