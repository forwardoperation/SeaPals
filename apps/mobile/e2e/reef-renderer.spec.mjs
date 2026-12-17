import { test, expect } from "@playwright/test";
import { readdir } from "node:fs/promises";
import { REEF_CONDITIONS, reefTheme } from "../../../src/app/simulator/livingReefState.mjs";

test.use({ serviceWorkers: "block" });

test("local 3D assets render, conditions change, red tide clears life, and the renderer cleans up", async ({ page }, testInfo) => {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if(message.type()==="error" && /THREE|WebGL|shader/i.test(message.text())) errors.push(message.text()); });
  const files = await readdir(new URL("../dist/assets/", import.meta.url));
  const rendererFile = files.find(file => /^livingReefRenderer-.*\.js$/.test(file));
  expect(rendererFile).toBeTruthy();
  await page.goto("/");
  const snapshot = {
    corals: [{ id:"c1",cardId:"brain-coral-stage-2",side:"player",stage:2,form:"boulder",seed:.2 },{id:"c2",cardId:"staghorn-coral-base",side:"opponent",stage:0,form:"branch",seed:.7}],
    creatures: [{id:"w1",cardId:"blue-whale",species:"whale",side:"player",large:true,seed:.45},{id:"s1",cardId:"reef-shark",species:"shark",side:"opponent",large:true,seed:.65}],
  };
  await page.evaluate(async ({ file, snapshot, theme }) => {
    const module = await import(`/assets/${file}`);
    const create = Object.values(module).find(value => typeof value === "function");
    const host = document.createElement("div"); host.id="reef-qa";
    Object.assign(host.style,{position:"fixed",inset:"0",zIndex:"9999"});document.body.append(host);
    window.reefQAState={snapshot,theme,arena:"reef",reducedMotion:true,paused:false,requireBaked:true};
    window.reefQA=create(host,window.reefQAState);
  }, { file:rendererFile,snapshot,theme:reefTheme(null) });
  const host=page.locator("#reef-qa");
  await expect(host.locator("canvas")).toHaveCount(1);
  // This clear-water fixture has four distinct models and no school card.
  const requested = new Set([...snapshot.corals,...snapshot.creatures].map(entry=>entry.cardId));
  await expect(host).toHaveAttribute("data-loaded-models",String(requested.size),{timeout:20000});
  await expect(host).toHaveAttribute("data-reef-missing-models","");
  await expect(host).toHaveAttribute("data-school-fish","0");
  await expect(host).toHaveAttribute("data-visible-creatures",String(snapshot.creatures.length));
  await expect.poll(()=>host.getAttribute("data-environment"), {timeout:20000}).toBe("unreal-bake");
  await expect.poll(()=>host.getAttribute("data-triangles")).not.toBe("0");
  await page.screenshot({path:testInfo.outputPath("reef-with-whale.png")});
  const images=[];
  for(const condition of ["murky-water","hurricane","red-tide","nutrient-rich","severe-coral-bleaching","midnight"]) {
    await page.evaluate(theme=>{window.reefQAState.theme=theme;window.reefQA.update(window.reefQAState);}, reefTheme(condition));
    // A GPU frame must complete after state submission, even when motion is off.
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    if(condition==="red-tide")await expect(host).toHaveAttribute("data-visible-creatures","0");
    images.push(await host.screenshot());
    await page.screenshot({path:testInfo.outputPath(`${condition}.png`)});
  }
  expect(new Set(images.map(image=>image.toString("base64"))).size).toBe(6);
  expect(Object.keys(REEF_CONDITIONS)).toHaveLength(16);
  await page.evaluate(()=>window.reefQA.dispose());
  await expect(host.locator("canvas")).toHaveCount(0);
  await expect(host.locator("img")).toHaveCount(0);
  expect(errors).toEqual([]);
});
