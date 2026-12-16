import { isTrustedSameOriginMutation } from "../../../../lib/sameOriginMutation.mjs";
import { normalizeFriendCode } from "../../../../lib/friendCode.mjs";

const REQUEST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATABASE_ERRORS = {
  profile_required: [409, "Set up your player profile first."],
  unknown_code: [404, "No player has that friend code. Check the code and try again."],
  own_code: [400, "Enter your friend’s code to send a request."],
};

function json(body, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } });
}

function parseAction(body) {
  if (body?.action === "request" && typeof body.code === "string") {
    const code = normalizeFriendCode(body.code);
    if (code) return { action: "request", target: code };
  }
  if (["accept", "decline", "cancel", "remove"].includes(body?.action) && REQUEST_ID.test(body?.id)) {
    return { action: body.action, target: body.id };
  }
  return null;
}

export function createFriendsHandler({ authorize, createAdmin }) {
  return async function handle(request) {
    let action = { action: "list", target: null };
    if (request.method === "POST") {
      if (!isTrustedSameOriginMutation(request)) return json({ error: "Open Friends on SeaRealm to make changes." }, 403);
      let body;
      try { body = await request.json(); } catch { return json({ error: "Invalid friend request." }, 400); }
      action = parseAction(body);
      if (!action) return json({ error: "Enter a valid friend code or choose a request." }, 400);
    }
    let account;
    try {
      account = await authorize();
    } catch (error) {
      if (error?.status === 401) return json({ error: "Sign in to see your friends." }, 401);
      if (error?.status === 403) return json({ error: "Complete account setup to use Friends." }, 403);
      return json({ error: "Accounts are temporarily unavailable." }, 503);
    }
    if (request.headers.get("x-searealm-player") !== account.id) {
      return json({ error: "Your signed-in player has changed. Reopen your profile." }, 409);
    }
    try {
      const { data, error } = await createAdmin().rpc("player_friends", {
        p_actor: account.id, p_action: action.action, p_target: action.target,
      });
      if (error) {
        const known = error.code === "P0001" && Object.hasOwn(DATABASE_ERRORS, error.message) && DATABASE_ERRORS[error.message];
        if (known) return json({ error: known[1] }, known[0]);
        throw new Error("Friends storage unavailable.");
      }
      return json({ friends: data });
    } catch {
      return json({ error: "Friends are temporarily unavailable. Try again shortly." }, 503);
    }
  };
}
