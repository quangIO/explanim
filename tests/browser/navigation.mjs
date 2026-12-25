import assert from 'node:assert/strict';
import { runFixture } from './harness.mjs';

await runFixture('navigation', async (page) => {
  await page.waitForFunction(() => window.navigationFixture);
  const results = [];
  // Each fullscreen request needs its own browser user activation.
  for (const args of [[false], [true], [false, true], [false, false, true]])
    results.push(await page.evaluate((args) => window.navigationFixture.run(...args), args));
  const callbacks = await page.evaluate(() => window.navigationFixture.instantCallbacks());

  for (const r of results) {
    for (const step of ['forward', 'backward', 'seek', 'jump'])
      assert.equal(r[step].uncovered, 0, `${r.reduced ? 'instant' : 'animated'} ${step}`);
    assert.equal(r.rapidUncovered, false);
    assert.deepEqual(r.position, { scene: 2, step: 0 });
  }
  assert.deepEqual(callbacks, [1, 10, 11, 10, 11, 11], 'Instant steps run each callback once');
});
