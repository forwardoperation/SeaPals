import { getAuthorizedPlayerAccount } from "@/lib/playerAccountServer";
import { createSupabaseAdmin } from "@/lib/supabaseAdmin";
import { createProgressHandler } from "./handler.mjs";

export const runtime = "nodejs";
const handle = createProgressHandler({ authorize: getAuthorizedPlayerAccount, createAdmin: createSupabaseAdmin });
export async function GET(request) { return handle(request); }
export async function POST(request) { return handle(request); }
