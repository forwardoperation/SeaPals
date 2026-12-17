import { expect, readPlayerValue, test } from "./signed-in-player.mjs";
import sharp from "sharp";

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

const center = async locator => {
  const { x, y, width, height } = await locator.boundingBox();
  return { x: x + width / 2, y: y + height / 2 };
};

// Locate the three cyan dots in the rendered image independently of layout
// coordinates. A bounding-box-only test can follow a displaced hit target.
async function paintedGrip(page) {
  const image = await page.screenshot({ scale: "css" });
  const { data, info: { width, height, channels } } = await sharp(image).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const x = Math.floor(width / 2);
  const rows = [];
  for (let y = Math.floor(height * .15); y < height * .75; y++) {
    const dot = dx => {
      const pixel = (y * width + x + dx) * channels;
      return Math.abs(data[pixel] - 165) < 20 && Math.abs(data[pixel + 1] - 243) < 20 && data[pixel + 2] > 232;
    };
    if (dot(-9) && dot(0) && dot(9) && !dot(-5) && !dot(5)) rows.push(y);
  }
  expect(rows.length, "three visible grip dots").toBeGreaterThan(0);
  expect(rows.at(-1) - rows[0]).toBeLessThan(6);
  return { x, y: (rows[0] + rows.at(-1) + 1) / 2 };
}

// Re-hit-test every move, including after crossing a pane boundary. A synthetic
// pointer has no native capture in either engine. This exercises the recovery
// path separately from Chromium's real browser touch and WebKit's mouse path.
async function finger(page, type, point, pointerId = 91, isPrimary = true, sendToWater = false) {
  await page.evaluate(({ type, point, pointerId, isPrimary, sendToWater }) => {
    const target = sendToWater ? document.querySelector('[data-hand-drop-zone="ecosystem"]') : document.elementFromPoint(point.x, point.y);
    target.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, composed: true, pointerType: "touch",
      pointerId, isPrimary, clientX: point.x, clientY: point.y,
      buttons: type === "pointerup" || type === "pointercancel" ? 0 : 1,
    }));
  }, { type, point, pointerId, isPrimary, sendToWater });
}

async function checkReefDrags(page, browserName) {
  const card = page.locator('#simulator-player-reef [data-hand-drop-coral-id]').first();
  const divider = page.getByRole("separator", { name: "Resize rival and player reef views" });
  const camera = () => card.evaluate(el => el.closest('[style*="scale("]').style.transform);
  const initial = await center(card);
  const before = await camera();
  const to = { x: initial.x - 54, y: initial.y + 16 };
  await drag(page, initial, to, browserName);
  await expect.poll(async () => Math.abs((await center(card)).x - to.x)).toBeLessThan(3);
  expect(await camera()).toBe(before);

  // A pan interrupted outside the reef must not join the next finger as a pinch.
  const blank = await page.locator('[data-hand-drop-zone="ecosystem"]').evaluate(el => {
    const rect = el.getBoundingClientRect();
    for (let y = rect.top + 20; y < rect.bottom; y += 20) {
      for (let x = rect.left + 60; x < rect.right - 40; x += 20) {
        const e = document.elementFromPoint(x, y);
        if (el.contains(e) && !e.closest('button,[data-coral], [data-card-id], [data-slot-drag-handle]')) return { x, y };
      }
    }
  });
  expect(blank).toBeTruthy();
  await finger(page, "pointerdown", blank, 80);
  await finger(page, "pointercancel", { x: 10, y: 10 }, 80);
  const start = await center(card);
  const end = { x: start.x + 64, y: start.y - 12 };
  // Force the first event onto the scrolling layer under the painted card.
  await finger(page, "pointerdown", start, 91, true, true);
  await finger(page, "pointermove", end);
  await finger(page, "pointerup", end);
  await expect.poll(async () => Math.abs((await center(card)).x - end.x)).toBeLessThan(3);
  expect(await camera()).toBe(before);

  const grip = await paintedGrip(page);
  const target = { x: grip.x + 8, y: grip.y - 74 };
  await finger(page, "pointerdown", grip, 91, true, true);
  await finger(page, "pointermove", target);
  await finger(page, "pointerup", target);
  await expect.poll(async () => Math.abs((await center(divider)).y - target.y)).toBeLessThan(3);
  await expect(divider).not.toHaveClass(/is-dragging/);

  // Missing pointer moves must not strand a touch on its original element.
  const grip2 = await center(divider);
  await finger(page, "pointerdown", grip2);
  await divider.evaluate((el, start) => {
    for (const type of ["touchmove", "touchend"]) {
      const sample = new Event(type, { bubbles: true, cancelable: true });
      const point = { clientX: start.x, clientY: start.y + 56, target: el, identifier: 3 };
      Object.defineProperty(sample, "touches", { value: type === "touchmove" ? [point] : [] });
      el.dispatchEvent(sample);
    }
  }, grip2);
  await expect.poll(async () => Math.abs((await center(divider)).y - grip2.y - 56)).toBeLessThan(3);
  await expect(divider).not.toHaveClass(/is-dragging/);

  // Empty water still pans, and a real second contact can still pinch.
  const water = { x: blank.x + 6, y: (await center(divider)).y + 52 };
  const baseline = await camera();
  await finger(page, "pointerdown", water, 92);
  const moved = { x: water.x + 24, y: water.y + 4 };
  await finger(page, "pointermove", moved, 92);
  await expect.poll(camera).not.toBe(baseline);
  const oneFinger = await camera();
  const second = { x: moved.x + 56, y: moved.y };
  await finger(page, "pointerdown", second, 93, false);
  const wider = { x: second.x + 36, y: second.y };
  await finger(page, "pointermove", wider, 93, false);
  await expect.poll(async () => (await camera()).split("scale(")[1]).not.toBe(oneFinger.split("scale(")[1]);
  await finger(page, "pointerup", wider, 93, false);
  await finger(page, "pointerup", moved, 92);
}

test("the background leaves the edge-to-edge divider and setup coral gestures intact", async ({page,context,browserName}, info) => {
  test.setTimeout(90000);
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
  await expect(shell).toHaveCSS("position","absolute");
  // Exercise a notched portrait viewport after the match has already mounted.
  await page.locator(".app-game-viewport").evaluate(el => el.style.setProperty("--game-safe-top", "59px"));
  const shellBox=await shell.boundingBox(),frameBox=await frame.boundingBox();
  expect(Math.abs(frameBox.y - shellBox.y - 59)).toBeLessThan(1);
  expect((await scene.boundingBox()).y).toBeCloseTo(0, 0);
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
  const point=await paintedGrip(page);
  expect(Math.abs((await center(divider)).y-point.y)).toBeLessThan(2);
  expect(await page.evaluate(p=>!!document.elementFromPoint(p.x,p.y)?.closest('[role="separator"]'),point)).toBe(true);
  expect(await page.evaluate(p=>!!document.elementFromPoint(p.x,p.y-37)?.closest('[role="separator"]'),point)).toBe(false);
  await drag(page,point,{x:point.x,y:point.y+70},browserName);
  await expect.poll(async()=>Number(await divider.getAttribute("aria-valuenow"))).toBeGreaterThan(initialSplit+5);
  expect(Math.abs((await paintedGrip(page)).y-point.y-70)).toBeLessThan(3);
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
  await checkReefDrags(page,browserName);
  expect(errors).toEqual([]);
});
