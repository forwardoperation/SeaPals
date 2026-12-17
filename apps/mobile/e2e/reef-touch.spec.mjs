import { expect, readPlayerValue, test } from "./signed-in-player.mjs";

async function drag(page, from, to, browserName, lift = false) {
  const start = lift ? { x: from.x, y: from.y - 28 } : from;
  if (browserName === "chromium") {
    // Real touch input, including browser hit testing and pointer capture.
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
      if (lift) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [start] });
      for (let step = 1; step <= 20; step++) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: start.x + (to.x-start.x)*step/20, y: start.y + (to.y-start.y)*step/20 }] });
        await page.waitForTimeout(20);
      }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } finally { await cdp.detach(); }
  } else {
    // Playwright WebKit exposes taps but no touch-drag API. Its real pointer
    // path still verifies CSS hit testing/capture, not synthetic DOM events.
    await page.mouse.move(from.x,from.y); await page.mouse.down();
    if (lift) await page.mouse.move(start.x,start.y,{steps:4});
    await page.mouse.move(to.x,to.y,{steps:20}); await page.mouse.up();
  }
}
const state = async page => (await readPlayerValue(page,"seapals.simulator-v2.resume.v1"))?.state;

test("the background leaves the edge-to-edge divider and setup coral gestures intact", async ({page,context,browserName}, info) => {
  const errors=[]; page.on("pageerror",error=>errors.push(error.message));
  await context.route("**/*", route=>new URL(route.request().url()).hostname==="127.0.0.1"?route.continue():route.abort());
  await page.goto("/#casual");
  await page.getByRole("button",{name:"Play computer",exact:true}).click();
  await page.getByRole("button",{name:"Match setup",exact:true}).click();
  await page.getByRole("button",{name:/^Start match$/i}).click();
  await page.getByRole("button",{name:/^Flip the opening coin/}).click();
  await page.getByRole("button",{name:"Begin Setup",exact:true}).click();
  // The unchanged opening-deal guard intentionally blocks board gestures.
  await expect(page.locator(".seapals-compact-turn-guard")).toHaveCount(0,{timeout:20000});
  const scene=page.locator("[data-living-reef-scene]");
  await expect(scene).toHaveAttribute("data-reef-status","ready",{timeout:20000});
  const frame=page.locator(".seapals-arena-frame"), shell=page.locator(".seapals-game-shell");
  await expect(frame).toHaveCSS("border-top-width","0px");
  await expect(frame).toHaveCSS("border-radius","0px");
  await expect(shell).toHaveCSS("padding-left","0px");
  const shellBox=await shell.boundingBox(),frameBox=await frame.boundingBox();
  expect(Math.abs(frameBox.x-shellBox.x)).toBeLessThan(1);
  expect(Math.abs(frameBox.width-shellBox.width)).toBeLessThan(1);
  const divider=page.getByRole("separator",{name:"Resize rival and player reef views"});
  const camera=page.getByRole("button",{name:"Camera and scene options",exact:true});
  expect(await camera.evaluate(el=>!!el.closest(".seapals-reef-divider"))).toBe(true);
  await expect(page.getByRole("combobox",{name:"View",exact:true})).toHaveCount(0);
  const initialSplit=Number(await divider.getAttribute("aria-valuenow"));
  await camera.click();
  const options=page.getByRole("dialog",{name:"Scene options",exact:true});
  await expect(options).toBeVisible();
  await options.getByRole("combobox",{name:"View",exact:true}).selectOption("platform");
  await expect(scene.locator("[data-camera-view]")).toHaveAttribute("data-camera-view","platform");
  await page.screenshot({path:info.outputPath("camera-menu.png")});
  await page.keyboard.press("Escape");
  await expect(options).toHaveCount(0);
  await expect(camera).toBeFocused();
  expect(Number(await divider.getAttribute("aria-valuenow"))).toBe(initialSplit);
  const box=await divider.boundingBox(),point={x:box.x+box.width/2,y:box.y+box.height/2};
  expect(await page.evaluate(p=>!!document.elementFromPoint(p.x,p.y)?.closest('[role="separator"]'),point)).toBe(true);
  await drag(page,point,{x:point.x,y:point.y+70},browserName);
  await expect.poll(async()=>Number(await divider.getAttribute("aria-valuenow"))).toBeGreaterThan(initialSplit+5);
  const hand=page.locator("[data-mobile-hand-dock]");
  const card=hand.locator('button[data-setup-playable="true"]').filter({hasText:/Coral/i}).first();
  await expect(card).toBeVisible(); await card.scrollIntoViewIfNeeded();
  const cardId=await card.getAttribute("data-card-id"),before=await state(page);
  const source=await card.boundingBox(),ocean=await page.locator('[data-hand-drop-zone="ecosystem"]').boundingBox();
  await drag(page,{x:source.x+source.width/2,y:source.y+source.height*.55},{x:ocean.x+ocean.width*.55,y:ocean.y+Math.min(ocean.height*.4,120)},browserName,true);
  await expect.poll(async()=>(await state(page))?.playerCorals?.length).toBe(before.playerCorals.length+1);
  const after=await state(page);
  expect(after.playerCorals.at(-1).cardId).toBe(cardId);
  expect(after.hand.length).toBe(before.hand.length-1);
  expect(after.rp).toBeLessThan(before.rp);
  await expect(page.locator("#simulator-player-reef").locator(`[data-card-id="${cardId}"]`).first()).toBeVisible();
  await page.screenshot({path:info.outputPath("coral-placed-after-divider-drag.png")});
  expect(errors).toEqual([]);
});
