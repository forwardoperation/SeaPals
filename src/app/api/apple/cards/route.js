import { createSupabaseAdmin } from "@/lib/supabaseAdmin";
import { recordCard, storeConfig } from "@/lib/playerCardStore.mjs";
import { cardVerifier, readAppleBody } from "@/lib/appleCardVerification.mjs";

export const runtime = "nodejs";

// App Store Server Notifications V2 also deliver refunds while the app is closed.
export async function POST(request) {
  const config = storeConfig();
  if (!config) return new Response(null, { status: 503 });
  const body = await readAppleBody(request);
  if (typeof body?.signedPayload !== "string") return new Response(null, { status: 400 });
  try {
    const verifier = cardVerifier(config);
    const event = await verifier.verifyAndDecodeNotification(body.signedPayload);
    if (["REFUND", "REVOKE", "REFUND_REVERSED", "ONE_TIME_CHARGE"].includes(event.notificationType)) {
      const transaction = await verifier.verifyAndDecodeTransaction(event.data.signedTransactionInfo);
      if (["REFUND", "REVOKE"].includes(event.notificationType) && transaction.revocationDate == null) throw new Error();
      await recordCard(createSupabaseAdmin(), transaction, config);
    }
    return new Response(null, { status: 200 });
  } catch { return new Response(null, { status: 503 }); }
}
