import assert from 'node:assert/strict';
import { runFixture } from './harness.mjs';

await runFixture('framework', async (page) => {
  await page.waitForFunction(() => window.frameworkFixture);
  const result = await page.evaluate(() => window.frameworkFixture.run());
  assert.deepEqual(result.starts, [
    { scene: 0, step: 0 },
    { scene: 0, step: 0 },
  ]);
  assert.deepEqual(result.position, { scene: 1, step: 0 });
  assert.deepEqual(result.otherPosition, { scene: 0, step: 0 });
  assert.ok(result.firstEvents > 4);
  assert.equal(result.otherEvents, 1);
  assert.equal(result.globalEvents, 0);
  assert.deepEqual(result.size, { width: 600, height: 800 });
  assert.equal(result.viewBox, '0 0 600 800');
  assert.deepEqual(result.canvas, [600, 800]);
  assert.deepEqual(result.layer, [300, 400]);
  assert.deepEqual(result.print, [600, 800]);
  assert.deepEqual(result.annotation, [true, false, '0 0 600 800']);
  assert.equal(result.finalTransform, 'translate(300 80)');
  for (const key of ['leftovers', 'removed', 'delayedLayers']) assert.equal(result[key], 0, key);
  assert.equal(result.aborted, true);
  assert.equal(result.disposed, 1);
  assert.equal(result.invalidSize, true);
  assert.equal(result.cleanupFailed, true);
  assert.equal(result.settledAfterFailure, true);
  assert.deepEqual(result.retryPosition, { scene: 1, step: 0 });
  assert.deepEqual(result.widgets, { unique: true, local: true, references: 8, bits: 4, bytes: 4 });
  assert.deepEqual(result.entry, {
    incoming: 80,
    intermediate: true,
    completed: 160,
    resized: 160,
    interrupted: 240,
    reverse: 160,
  });
});
