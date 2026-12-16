import { createSupabaseAdmin } from "@/lib/supabaseAdmin";
import { prebuiltDecks } from "@/data/decks/prebuiltDecks";
import { createMultiplayerReport } from "./handler.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const report = createMultiplayerReport({ createAdmin: createSupabaseAdmin, decks: prebuiltDecks });

export async function GET() {
  return report();
}
