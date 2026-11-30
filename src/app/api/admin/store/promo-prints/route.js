import { storeOrderAdminAuthorized } from "@/lib/store/adminOrderAuth.mjs";
import { uuid, mutationOriginAllowed } from "@/lib/manufacturing/integration.mjs";
import { json, body, promoService } from "@/lib/manufacturing/server";

export const runtime = "nodejs";

export async function GET(request) {
  if (!storeOrderAdminAuthorized(request)) return json({ error: "Unauthorized." }, 401);
  const orderId = new URL(request.url).searchParams.get("orderId");
  if (!uuid(orderId)) return json({ error: "Invalid order ID." }, 400);
  try {
    return json({ job: await promoService().status(orderId) });
  } catch {
    return json({ error: "Could not load the promo print status." }, 503);
  }
}

export async function POST(request) {
  if (!storeOrderAdminAuthorized(request) || !mutationOriginAllowed(request)) return json({ error: "Unauthorized." }, 401);
  let input;
  try { input = await body(request); } catch { return json({ error: "Invalid print request." }, 400); }
  if (!uuid(input?.orderId) || !["reprint", "confirm"].includes(input.action) ||
      typeof input.expectedUpdatedAt !== "string" || !Number.isFinite(Date.parse(input.expectedUpdatedAt)))
    return json({ error: "Select an order and its current print status." }, 400);
  try {
    return json({ job: await promoService().review(input.orderId, input.action, input.expectedUpdatedAt) });
  } catch (error) {
    return json({ error: error.status === 409 ? error.message : "Could not update the promo print status." }, error.status || 503);
  }
}
