import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { createJiti } from "jiti";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const component = new URL("./PromoPrintPanel.jsx", import.meta.url);
const jiti = createJiti(import.meta.url, { fsCache: false, jsx: { runtime: "automatic" } });
const compiled = jiti.transform({ source: await readFile(component, "utf8"), filename: fileURLToPath(component), jsx: { runtime: "automatic" } });
const compiledModule = { exports: {} };
new Function("require", "module", "exports", compiled)(createRequire(import.meta.url), compiledModule, compiledModule.exports);
const { PromoPrintStatus } = compiledModule.exports;
const render = (job, busy = false) => renderToStaticMarkup(createElement(PromoPrintStatus, { job, busy }));

test("staff can monitor print states and retry only from review or submitted", () => {
  assert.match(render(null), /No separate promo sheet job/);
  for (const status of ["queued", "preparing", "submitting"]) {
    const html = render({ status, sheet_count: 2 });
    assert.match(html, /2 sheets/);
    assert.doesNotMatch(html, /<button|<input/);
  }
  const submitted = render({ status: "submitted", sheet_count: 1 });
  assert.match(submitted, /Reprint the same sheets/);
  assert.doesNotMatch(submitted, /Confirm sheets printed/);
  assert.match(render({ status: "submitted" }, true), /<button[^>]*disabled/);
});

test("physical confirmation requires inspection and code values stay off the staff screen", () => {
  const html = render({ status: "needs_review", issue: "Spool error 1234-abcd-1234-abcd", codes: ["1234567890123456"] });
  assert.match(html, /I checked the printer output/);
  assert.match(html, /<button[^>]*disabled=""[^>]*>Confirm sheets printed/);
  assert.match(html, /Reprint the same sheets/);
  assert.doesNotMatch(html, /1234/);
});

test("retired offers show the original count and audit status without queue or reprint controls", () => {
  for (const status of ["queued", "preparing", "submitting", "submitted", "needs_review"]) {
    const html = render({ status, sheet_count: 2, retired: true });
    assert.match(html, /Retired promo offer · 2 sheets/);
    assert.ok(html.includes("Last recorded printer status was " + status.replaceAll("_", " ")));
    assert.doesNotMatch(html, /<button|<input|Queued for printing/);
  }
});
