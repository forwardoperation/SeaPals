import { authenticated, mutationOriginAllowed, uuid } from "@/lib/manufacturing/integration.mjs";
import { body, json, promoService } from "@/lib/manufacturing/server";
import { getStoreConfiguration } from "@/lib/store/catalog";

export const runtime = "nodejs";

function authorized(request) {
  return authenticated(request, process.env, "operator") && mutationOriginAllowed(request);
}

export async function GET(request) {
  if (!authorized(request)) return json({ error: "Unauthorized." }, 401);
  try {
    return json({ jobs: await promoService().listManual() });
  } catch {
    return json({ error: "Could not load manual promo sheets." }, 503);
  }
}

export async function POST(request) {
  if (!authorized(request)) return json({ error: "Unauthorized." }, 401);
  let input;
  try { input = await body(request); } catch { return json({ error: "Invalid print request." }, 400); }
  try {
    if (input?.action === "create" && uuid(input.requestId)) {
      const { paymentMode } = getStoreConfiguration();
      if (!["test", "live"].includes(paymentMode)) return json({ error: "Configure the store payment mode before requesting a sheet." }, 503);
      return json({ job: await promoService().createManual(input.requestId, paymentMode === "live") });
    }
    if (["confirm", "reprint"].includes(input?.action) && uuid(input.jobId) &&
        typeof input.expectedUpdatedAt === "string" && Number.isFinite(Date.parse(input.expectedUpdatedAt))) {
      return json({ job: await promoService().review(input.jobId, input.action, input.expectedUpdatedAt, "manual") });
    }
    return json({ error: "Select a manual sheet and its current print status, or start a new sheet request." }, 400);
  } catch (error) {
    return json({ error: error.status === 409 ? error.message : "Could not update the manual promo sheets." }, error.status || 503);
  }
}
