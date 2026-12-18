import { test, expect } from "@playwright/test";
import { startedPlayer } from "../test/playerFixtures.mjs";

// Replace Capacitor's native plugin boundary only in this isolated browser.
// No payment, email, external host, StoreKit sandbox or device account is used.
async function mockIOS(page, outcome) {
  await page.addInitScript(({ progress, outcome }) => {
    const accountId = "00000000-0000-4000-a000-000000000001";
    const store = { enabled: true, environment: "Sandbox", unlocked: [] };
    const tx = { id: "42", signedTransaction: "simulated", accountId, productId: "com.searealm.simulator.card.great-white" };
    const header = (name, methods) => ({ name, methods: [
      ...methods.map(name => ({ name, rtype: "promise" })), { name: "addListener", rtype: "callback" },
      { name: "removeListener", rtype: "promise" },
    ] });
    window.nativeCalls = [];
    window.CapacitorCustomPlatform = { name: "ios" };
    window.Capacitor = {
      PluginHeaders: [header("Preferences", ["get", "set", "remove"]), header("App", []), header("CapacitorHttp", ["request"]),
        header("CardStore", ["recover", "price", "buy", "finish"])],
      nativeCallback() { return "callback"; },
      async nativePromise(plugin, method, args) {
        if (method === "removeListener") return;
        if (plugin === "Preferences") {
          if (method === "get") return { value: localStorage.getItem(args.key) };
          if (method === "set") localStorage.setItem(args.key, args.value);
          if (method === "remove") localStorage.removeItem(args.key);
          return;
        }
        if (plugin === "CapacitorHttp") {
          const path = new URL(args.url).pathname;
          const data = args.data;
          if (path.endsWith("/progress")) return { status: 200, data: { accountId, revision: 1, progress, store } };
          if (path.endsWith("/cards")) {
            window.nativeCalls.push(data.action);
            if (data.action === "verify" && data.code !== "123456") return { status: 400, data: {} };
            if (data.action === "deliver" && data.signedTransaction === tx.signedTransaction) store.unlocked = ["great-white"];
            return { status: 200, data: { accountId, approved: true, store, cardId: "great-white" } };
          }
          return { status: 200, data: { accountId, friends: [], matches: [] } };
        }
        if (plugin !== "CardStore") throw new Error("Unexpected native call");
        if (method === "recover") return { transactions: args.restore ? [tx] : [] };
        window.nativeCalls.push(method);
        if (method === "price") return { displayPrice: "£8.99", allowed: true };
        if (method === "buy") {
          if (args.environment !== "Sandbox" || args.productId !== tx.productId || args.accountId !== accountId || args.displayPrice !== "£8.99") throw Error("Wrong Apple product");
          return outcome === "success" ? tx : { status: outcome };
        }
      },
    };
  }, { progress: startedPlayer(), outcome });
}

for (const result of ["success", "cancelled", "pending"]) test("adult-only Apple single · " + result, async ({ page }, info) => {
  await mockIOS(page, result);
  await page.goto("/#shop");
  await expect(page.getByText(/£/)).toHaveCount(0);
  await page.getByRole("button", { name: "Grown-ups" }).click();
  const dialog = page.getByRole("dialog", { name: "Grown-ups" });
  await expect(dialog.getByText(/Buy with Apple|Restore purchases/)).toHaveCount(0);
  await dialog.getByRole("button", { name: "Send adult code" }).click();
  const code = dialog.getByLabel("Adult verification code");
  await code.fill("123450");
  await dialog.getByRole("button", { name: "Verify code" }).click();
  await expect(dialog.getByRole("status")).toContainText("latest code");
  await expect(dialog.getByText(/Buy with Apple|Restore purchases/)).toHaveCount(0);
  await code.fill("123456");
  await dialog.getByRole("button", { name: "Verify code" }).click();
  await expect(dialog.locator(".adult-card-list button")).toHaveCount(192);
  await expect(dialog.getByRole("button", { name: /Red Tide|Algae Bloom/ })).toHaveCount(0);
  await dialog.getByRole("searchbox").fill("Great White");
  await dialog.getByRole("button", { name: /Great White/ }).click();
  const buy = dialog.getByRole("button", { name: "Buy with Apple · £8.99" });
  await expect(buy).toBeVisible();
  if (result === "success") await page.screenshot({ path: info.outputPath("adult.png") });
  await buy.click();
  await expect(dialog.getByRole("status")).toContainText(result === "success" ? "Card saved" : result === "pending" ? "Waiting for Apple" : "cancelled");
  expect(await page.evaluate(() => window.nativeCalls)).toEqual(["send", "verify", "verify", "price", "buy",
    ...(result === "success" ? ["deliver", "finish"] : [])]);
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(page.locator(".shop-wallet strong")).toHaveText("0");
  const card = page.getByRole("button", { name: "Great White, 1500 credits" });
  await expect(card).toContainText(result === "success" ? "1 owned" : "0 owned");
  if (result === "success") {
    await page.getByRole("button", { name: "Grown-ups" }).click();
    await dialog.getByRole("button", { name: "Send adult code" }).click();
    await code.fill("123456");
    await dialog.getByRole("button", { name: "Verify code" }).click();
    await dialog.getByRole("button", { name: "Restore purchases" }).click();
    await expect(dialog.getByRole("status")).toContainText("Finished checking");
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(card).toContainText("1 owned");
  }
});
