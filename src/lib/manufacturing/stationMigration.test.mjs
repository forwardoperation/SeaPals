import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migration = await readFile(new URL("../../../supabase/manufacturing-station.sql", import.meta.url), "utf8");
async function fixture(t) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create table manufacturing_orders(order_id uuid primary key,display_number text,phase text,issue text,job_kind text,
      state jsonb,leased_until timestamptz,updated_at timestamptz default now(),inventory_posted_at timestamptz,inventory_released_at timestamptz);`);
  await db.exec(migration);
  return db;
}

test("the full-queue alert snapshot follows actual sheet sides and current leases and reveals no stored job data", async t => {
  const db = await fixture(t);
  const add = async (label, { phase = "active", jobKind = "order", sheets = {}, ticket = "submitted",
    lease = null, posted = null, released = null, hold = false } = {}) => {
    await db.query(`insert into manufacturing_orders(order_id,display_number,job_kind,phase,state,leased_until,issue,
      inventory_posted_at,inventory_released_at) values($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [randomUUID(), label, jobKind, phase, { hold, sheets, ticket: { ticket }, events: [{ type: "needs_review" }] },
        lease, phase === "blocked" ? "Check the printer" : null, posted, released]);
  };
  const expired = new Date(Date.now() - 120000).toISOString(), active = new Date(Date.now() + 120000).toISOString();
  await add("preflight", { phase: "blocked" });
  await add("held", { hold: true });
  await add("back", { sheets: { one: { fronts: "submitted", backs: "needs_review" } } });
  await add("flyer", { jobKind: "stock", sheets: { one: { kind: "flyer", fronts: "needs_review" } } });
  await add("ticket", { ticket: "needs_review" });
  await add("interrupted", { sheets: { one: { fronts: "submitting" } }, lease: expired });
  await add("ticket-no-lease", { ticket: "submitting" });
  await add("active", { sheets: { one: { fronts: "submitting" } }, lease: active });
  await add("obsolete-stock-ticket", { jobKind: "stock", ticket: "needs_review" });
  await add("obsolete-stock-submission", { jobKind: "stock", ticket: "submitting", lease: expired });
  await add("no-flyer-back", { sheets: { one: { kind: "flyer", fronts: "submitted", backs: "needs_review" } } });
  await add("received-stock", { phase: "blocked", posted: expired });
  await add("released-order", { phase: "blocked", released: expired });
  await db.exec(`insert into manufacturing_orders(order_id,display_number,phase,job_kind,state)
    select gen_random_uuid(),'other-' || n,'complete','order','{"ticket":{"ticket":"confirmed"}}' from generate_series(1,1100) n;`);
  await db.exec(migration);
  const read = async () => (await db.query("select manufacturing_print_alerts() as alerts")).rows[0].alerts;
  const alerts = await read(), byName = Object.fromEntries(alerts.map(row => [row.display_number, row.kind]));
  assert.deepEqual(byName, { preflight: "blocked", held: "blocked", back: "review", flyer: "review", ticket: "review",
    interrupted: "interrupted", "ticket-no-lease": "interrupted" });
  for (const row of alerts) assert.deepEqual(Object.keys(row).sort(), ["display_number", "issue", "kind", "order_id", "phase"]);
  assert.equal(alerts.find(row => row.display_number === "preflight").issue, "Check the printer");
  await db.query("update manufacturing_orders set leased_until=$1 where display_number='active'", [expired]);
  assert.equal((await read()).find(row => row.display_number === "active").kind, "interrupted");
  await db.exec("update manufacturing_orders set state='{}',phase='awaiting_operator' where display_number='back'");
  assert.ok(!(await read()).some(row => row.display_number === "back"));
});

test("printer telemetry is a private, monotonic singleton and only the service can read job alerts", async t => {
  const db = await fixture(t);
  for (const role of ["anon", "authenticated"]) {
    await db.exec("set role " + role);
    await assert.rejects(db.query("select manufacturing_print_alerts()"), /permission denied/);
    await assert.rejects(db.query("select * from manufacturing_printer_status"), /permission denied/);
    await assert.rejects(db.query("insert into manufacturing_printer_status(printers) values('[]')"), /permission denied/);
    await db.exec("reset role");
  }
  await db.exec("set role service_role");
  assert.deepEqual((await db.query("select manufacturing_print_alerts() as alerts")).rows[0].alerts, []);
  const upsert = (printers, time) => db.query(`insert into manufacturing_printer_status (id,printers,observed_at)
    values (true,$1,$2) on conflict(id) do update set printers=excluded.printers,observed_at=excluded.observed_at`, [printers,time]);
  const current = [{ name: "Epson", role: "fronts", ink: [] }];
  await upsert([], "2026-11-01Z");
  await upsert(JSON.stringify(current), "2026-11-03Z");
  await upsert([], "2026-11-02Z");
  const { rows } = await db.query("select * from manufacturing_printer_status");
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].printers, current);
  assert.equal(new Date(rows[0].observed_at).toISOString(), "2026-11-03T00:00:00.000Z");
  await assert.rejects(db.query("insert into manufacturing_printer_status(id,printers) values(false,'[]')"), /check constraint/);
  await assert.rejects(upsert("{}", "2026-11-04Z"), /check constraint/);
  await assert.rejects(db.query("delete from manufacturing_printer_status"), /permission denied/);
});
