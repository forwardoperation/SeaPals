import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { PGlite } from "@electric-sql/pglite";
import { createFriendsHandler } from "../../../src/app/api/players/friends/handler.mjs";
import { mockPlayerProgress } from "./signed-in-player.mjs";

test("two signed-in players can create profiles, exchange a friend request, and remove the friendship", async ({ page, browser, baseURL }) => {
  const db = await PGlite.create();
  const other = await browser.newPage({ viewport: page.viewportSize() });
  const alice = { id: "d0556d60-e949-4582-a449-b12ddc27b269", email: "alice@example.invalid" };
  const ben = { id: "e446ccdb-c259-4b78-b26d-61d077d09524", email: "ben@example.invalid" };
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);`);
    await db.exec(await readFile(new URL("../../../supabase/players-social.sql", import.meta.url), "utf8"));
    await db.query("insert into auth.users(id) values ($1), ($2)", [alice.id, ben.id]);

    async function openProfile(tab, account) {
      // Serve the hosted route from the local browser-test build. Only these
      // synthetic account sessions and this disposable database are used.
      await tab.route("**/app/index.html", async (route) =>
        route.fulfill({ response: await tab.request.get(new URL("/", baseURL).href) }));
      await mockPlayerProgress(tab, account.id);
      await tab.route("**/api/players/matches", route => route.fulfill({ json: { matches: [] } }));
      await tab.route("**/api/players/profile", async (route) => {
        if (route.request().method() === "POST") {
          expect(route.request().headers()["x-searealm-player"]).toBe(account.id);
          const { displayName } = route.request().postDataJSON();
          await db.query(`insert into public.player_profiles (user_id,display_name) values ($1,$2)
            on conflict (user_id) do update set display_name=excluded.display_name`, [account.id, displayName]);
        }
        const { rows } = await db.query('select display_name as "displayName", friend_code as "friendCode" from public.player_profiles where user_id=$1', [account.id]);
        await route.fulfill({ json: { account, profile: rows[0] ?? null } });
      });
      const friends = createFriendsHandler({
        authorize: async () => ({ id: account.id }),
        createAdmin: () => ({
          async rpc(name, { p_actor, p_action, p_target }) {
            expect(name).toBe("player_friends");
            try {
              const { rows } = await db.query("select public.player_friends($1,$2,$3) as friends", [p_actor, p_action, p_target]);
              return { data: rows[0].friends };
            } catch (error) { return { error }; }
          },
        }),
      });
      await tab.route("**/api/players/friends", async (route) => {
        const request = route.request();
        const response = await friends(new Request(request.url(), {
          method: request.method(), headers: request.headers(), body: request.postData(),
        }));
        await route.fulfill({ status: response.status, json: await response.json() });
      });
      await tab.goto(new URL("/app/index.html#profile", baseURL).href);
      await tab.getByRole("textbox", { name: "Player name", exact: true }).fill(account === alice ? "Lagoon" : "Open Ocean");
      await tab.getByRole("button", { name: "Create profile", exact: true }).click();
      await expect(tab.getByRole("heading", { name: "Friends", exact: true })).toBeVisible();
    }
    await openProfile(page, alice);
    await openProfile(other, ben);
    const friendCode = await other.getByLabel("Your friend code", { exact: true }).inputValue();
    await other.getByRole("button", { name: "Edit name", exact: true }).click();
    await other.getByLabel("Player name", { exact: true }).fill("Blue Reef");
    await other.getByRole("button", { name: "Save name", exact: true }).click();
    await expect(other.getByRole("heading", { name: "Blue Reef", exact: true })).toBeVisible();
    await expect(other.getByLabel("Your friend code", { exact: true })).toHaveValue(friendCode);
    await page.getByLabel("Add a friend", { exact: true }).fill(friendCode);
    await page.getByRole("button", { name: "Send request" }).click();
    await expect(page.getByRole("heading", { name: "Sent requests" })).toBeVisible();
    await other.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(other.getByRole("heading", { name: "Friend requests" })).toBeVisible();
    await other.getByRole("button", { name: "Accept", exact: true }).click();
    await expect(other.getByRole("heading", { name: "Your friends" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("listitem").filter({ hasText: "Blue Reef" })).toContainText("Remove");
    await page.getByRole("button", { name: "Remove", exact: true }).click();
    await page.getByRole("button", { name: "Remove friend", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Your friends" })).toHaveCount(0);
    await other.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(other.getByRole("heading", { name: "Your friends" })).toHaveCount(0);
  } finally {
    await other.close();
    await db.close();
  }
});
