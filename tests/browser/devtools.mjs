import assert from 'node:assert/strict';
import { runFixture } from './harness.mjs';

await runFixture('devtools', async (page) => {
  await page.waitForFunction(() => window.dxFixture);
  await page.evaluate(() => window.dxFixture.session.ready);
  assert.equal(await page.locator('[data-explanim-devtools]').count(), 1);
  assert.equal(await page.locator('[data-scene]').inputValue(), 'first');
  await page.evaluate(() => window.dxFixture.session.deck.goTo('first', 'move'));
  await page.locator('[data-action="replay"]').click();
  await page.waitForTimeout(60);
  await page.locator('[data-action="pause"]').click();
  const held = await page.evaluate(() => window.dxFixture.session.deck.inspect());
  assert.equal(held.paused, true);
  assert.ok(held.time > 0 && held.time < held.duration);
  await page.waitForTimeout(80);
  assert.ok(
    Math.abs(
      (await page.evaluate(() => window.dxFixture.session.deck.inspect())).time - held.time,
    ) < 0.001,
  );
  await page.locator('[data-action="back-frame"]').click();
  await page.waitForFunction(() => !window.dxFixture.session.deck.inspect().building);
  const backwards = await page.evaluate(() => window.dxFixture.session.deck.inspect());
  assert.ok(backwards.time < held.time, 'Backward frame rebuilds and replays');
  await page.getByText('Geometry overlays', { exact: true }).click();
  await page.locator('[data-connectors]').check();
  await page.locator('[data-boxes]').check();
  await page.waitForFunction(
    () =>
      document.querySelector('[data-explanim-devtools]').shadowRoot.querySelector('.overlay')
        .childElementCount > 0,
  );
  await page.locator('[data-scene]').selectOption('second');
  await page.waitForFunction(
    () =>
      window.dxFixture.session.deck.position.scene === 1 && window.dxFixture.session.deck.settled,
  );
  const report = await page.evaluate(() => window.dxFixture.report());
  assert.equal(report.from, 'first');
  assert.equal(report.to, 'second');
  assert.equal(report.decisions.find((item) => item.key === 'marker').mode, 'retained-graphic');
  assert.match(await page.locator('[data-handoff-report]').textContent(), /Identical SVG paint/);
  const failure = await page.evaluate(async () => {
    try {
      await window.dxFixture.session.deck.goTo('broken');
    } catch (error) {
      return { message: error.message, reproduction: error.reproduction };
    }
  });
  assert.match(failure.message, /\[broken \/ start\] build: expected fixture failure/);
  assert.match(failure.reproduction, /#s2\.0$/);
  await page.evaluate(() => window.dxFixture.session.deck.goTo('second', 'move'));
  const before = await page.evaluate(() => window.dxFixture.disposed());
  await page.evaluate(() => window.dxFixture.session.destroy());
  assert.equal(await page.locator('[data-explanim-devtools]').count(), 0);
  assert.equal(await page.locator('.layer').count(), 0);
  assert.equal(await page.evaluate(() => window.dxFixture.disposed()), before + 1);
});
