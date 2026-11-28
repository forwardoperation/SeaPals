export const QUEUE_PAGE_SIZE = 6;
const filters = ["open", "ready", "complete", "all"];

export function parseQueueQuery(params) {
  const pageText = params.get("queuePage") ?? "1";
  const page = Number(pageText);
  const filter = params.get("queueFilter") || "open";
  const search = (params.get("queueSearch") || "").trim();
  if (!/^\d+$/.test(pageText) || !Number.isSafeInteger(page) || page < 1 || page > 1000000 ||
      !filters.includes(filter) || search.length > 100 || /[\u0000-\u001F\u007F]/.test(search)) {
    throw Object.assign(new Error("Invalid queue page, filter, or job number."), { status: 400 });
  }
  return { page, filter, search };
}

export async function readQueuePage(db, { page, filter, search }) {
  const start = (page - 1) * QUEUE_PAGE_SIZE;
  let query = db.from("manufacturing_orders").select(
    "order_id,job_kind,display_number,stock_request,inventory_posted_at,print_requested_at,phase,created_at,store_orders!customer_order_id(order_number,production_due_date,payment_livemode,store_order_items!order_id(product_name,quantity))",
    { count: "exact" },
  );
  if (filter === "open") query = query.is("inventory_posted_at", null).or("phase.neq.complete,job_kind.eq.stock");
  if (filter === "complete") query = query.or("inventory_posted_at.not.is.null,and(phase.eq.complete,job_kind.neq.stock)");
  if (filter === "ready") query = query.eq("phase", "queued").is("print_requested_at", null)
    .is("inventory_posted_at", null).is("inventory_consumed_at", null).is("inventory_released_at", null);
  // PostgreSQL's literal-pattern prefix keeps *, %, _, and pasted punctuation literal.
  if (search) query = query.regexIMatch("display_number", "***=" + search);
  const { data, count, error } = await query.order("created_at", { ascending: false })
    .order("order_id", { ascending: false }).range(start, start + QUEUE_PAGE_SIZE - 1);
  // A live queue can shrink while the operator is looking at its last page.
  if (page > 1 && (error?.code === "PGRST103" || (!error && !data.length))) {
    return readQueuePage(db, { page: 1, filter, search });
  }
  if (error) throw new Error("Could not read the manufacturing queue.");
  return { orders: data, total: count, page };
}
