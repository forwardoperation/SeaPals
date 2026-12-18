import { test, expect } from '@playwright/test';
import { readFile, readdir } from 'node:fs/promises';
import { createJiti } from 'jiti';
import { buildReefSnapshot, reefTheme } from '../../../src/app/simulator/livingReefState.mjs';

test.use({ serviceWorkers: 'block' });

test('the built arena binds all SeaRealm clips, school stages and Abyss residents', async ({ page }) => {
  test.setTimeout(100000);
  const { cardsById } = createJiti(import.meta.url, { fsCache: false })('../../../src/data/cards/index.js');
  const dist = new URL('../dist/', import.meta.url);
  const files = await readdir(new URL('assets/', dist));
  const file = files.find(name => /^livingReefRenderer-.*\.js$/.test(name));
  const { models } = JSON.parse(await readFile(new URL('models/reef/manifest.json', dist)));
  const rigs = models.filter(m => m.swimRig === 'searealm-clip');
  const played = rigs.flatMap(m => m.cardIds).filter(id => cardsById[id]?.kind === 'creature');
  expect(played).toHaveLength(82);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && /WebGL|THREE|shader/i.test(m.text())) errors.push(m.text());
  });
  page.on('response', response => {
    if (response.url().includes('/models/reef/') && response.status() >= 400) errors.push(response.url());
  });
  await page.route('**/__reef_test', route => route.fulfill({
    contentType: 'text/html', body: '<style>body{margin:0}#scene{position:fixed;inset:0}</style><div id="scene"></div>',
  }));
  await page.goto('/__reef_test');
  const host = page.locator('#scene');
  async function show(reefCreatures, habitats = []) {
    const snapshot = buildReefSnapshot({ cardsById, player: { reefCreatures, habitats } });
    const state = { snapshot, arena: 'deep', theme: reefTheme('clear-water', 'deep'), cameraView: 'top-down',
      reducedMotion: true, paused: false, requireBaked: true };
    await page.evaluate(async ({ file, state }) => {
      if (window.reef) return window.reef.update(state);
      const { createLivingReefRenderer } = await import('/assets/' + file);
      window.reef = createLivingReefRenderer(document.querySelector('#scene'), state);
    }, { file, state });
    await expect(host).toHaveAttribute('data-reef-missing-models', '');
  }
  const solo = rigs.filter(m => !m.school && played.includes(m.cardIds[0])).map(m => m.cardIds[0]);
  for (let i = 0; i < solo.length; i += 10) {
    const batch = solo.slice(i, i + 10);
    await show(batch);
    await expect(host).toHaveAttribute('data-reef-animated-cards', batch.join(','), { timeout: 15000 });
    await expect(host).toHaveAttribute('data-visible-creatures', String(batch.length));
  }
  for (const school of rigs.filter(m => m.school)) {
    for (const id of school.cardIds) {
      await show([id]);
      await expect(host).toHaveAttribute('data-school-model', school.key.slice('searealm-'.length));
      await expect(host).toHaveAttribute('data-school-fish', id.endsWith('base') ? '60' : id.endsWith('1') ? '105' : '150');
    }
  }
  await show([], ['abyss']);
  await expect(host).toHaveAttribute('data-reef-animated-cards', 'yeti-crab,hatchetfish,bloody-belly-comb-jelly');
  await expect(host).toHaveAttribute('data-school-model', 'krill-bloom');
  await page.evaluate(() => window.reef.dispose());
  await expect(host.locator('canvas')).toHaveCount(0);
  expect(errors).toEqual([]);
});
