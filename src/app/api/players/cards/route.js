import { createClient } from "@supabase/supabase-js";
import { getAuthorizedPlayerAccount } from "@/lib/playerAccountServer";
import { createSupabaseAdmin } from "@/lib/supabaseAdmin";
import { createCardsHandler } from "./handler.mjs";

export const runtime = "nodejs";
const handle = createCardsHandler({
  authorize: getAuthorizedPlayerAccount, createAdmin: createSupabaseAdmin,
  // Separate, ephemeral OTP session. Do not replace the player's login cookies.
  createGate: () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }),
});
export async function POST(request) { return handle(request); }
