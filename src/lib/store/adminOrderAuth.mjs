import { timingSafeEqual } from "node:crypto";

export function storeOrderAdminAuthorized(request) {
  const configured = Buffer.from(process.env.STORE_ADMIN_TOKEN?.trim() || "");
  const provided = Buffer.from(request.headers.get("x-admin-token")?.trim() || "");
  return configured.length > 0 && configured.length === provided.length && timingSafeEqual(configured, provided);
}
