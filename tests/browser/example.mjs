import assert from 'node:assert/strict';
import { previewExample, withPage } from './harness.mjs';

await withPage(await previewExample(), async (page, url) => {
  const requests = [];
  page.on('request', (req) => requests.push(req.url()));
  const height = page.locator('[data-height]');
  const ready = async (beat, expected) => {
    await page.waitForFunction(
      (step) =>
        location.hash === '#s0.' + step &&
        document.querySelector('.stage').dataset.transitioning === 'false',
      beat,
    );
    assert.equal(await height.textContent(), expected);
    assert.equal(
      await page.locator('[aria-current="step"]').getAttribute('aria-label'),
      `Go to beat ${beat + 1}`,
    );
  };
  await page.goto(url + '?debug=1');
  await ready(0, '0.71');
  assert.equal(await page.locator('[data-explanim-devtools]').count(), 0);
  assert.ok(requests.every((req) => req.startsWith(url) && !/devtools|inspector/.test(req)));
  assert.equal(await page.getByRole('heading').count(), 1);

  // Inspect the same two DOM nodes on each animation frame, including arrival.
  const motion = await page.evaluate(async () => {
    const point = document.querySelector('[data-point]');
    const sample = document.querySelector('[data-sample]');
    const positions = new Set();
    let error = 0;
    document.querySelector('.nav-next').click();
    do {
      await new Promise(requestAnimationFrame);
      const a = point.getBoundingClientRect();
      const b = sample.getBoundingClientRect();
      if (!point.isConnected || !sample.isConnected || !a.width || !b.width)
        throw new Error('Marker disappeared');
      error = Math.max(error, Math.abs(a.y - b.y));
      positions.add(a.y);
    } while (document.querySelector('.stage').dataset.transitioning === 'true');
    return { frames: positions.size, error };
  });
  assert.ok(motion.frames > 3 && motion.error < 0.1);
  await ready(1, '1.00');
  await page.getByRole('button', { name: 'Replay beat' }).click();
  await ready(1, '1.00');
  await page.keyboard.press('ArrowRight');
  await ready(2, '0.00');
  await page.keyboard.press('ArrowLeft');
  await ready(1, '1.00');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await ready(4, '0.00');
  assert.ok(await page.locator('.nav-next').isDisabled());

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(url + '?reduced#s0.3');
  await ready(3, '-1.00');
  for (const [width, height] of [
    [390, 844],
    [844, 390],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
    );
    const fits = await page.evaluate(() => {
      const bounds = document.querySelector('.stage').getBoundingClientRect();
      return (
        [...document.querySelectorAll('.layer-svg text,.layer-dom > *')].every((node) => {
          const box = node.getBoundingClientRect();
          return (
            box.left >= bounds.left &&
            box.right <= bounds.right &&
            box.top >= bounds.top &&
            box.bottom <= bounds.bottom
          );
        }) && document.body.scrollWidth <= innerWidth
      );
    });
    assert.ok(fits, `Stage overflow at ${width}x${height}`);
  }
  await page.getByRole('button', { name: 'Go to beat 1' }).click();
  await ready(0, '0.71');
  const popup = async (key) => {
    const opened = page.waitForEvent('popup');
    await page.keyboard.press(key);
    return opened;
  };
  const speaker = await popup('s');
  await speaker.waitForSelector('.speaker-notes p');
  assert.match(await speaker.locator('.speaker-notes p').innerText(), /dashed line/);
  await speaker.locator('[data-action="next"]').click();
  await ready(1, '1.00');
  await speaker.close();

  const print = await popup('e');
  await print.locator('select').selectOption('beats');
  await print.locator('[data-action="prepare"]').click();
  await print.waitForSelector('[data-action="print"]:enabled');
  assert.deepEqual(await print.locator('.print-page [data-height]').allTextContents(), [
    '0.71',
    '1.00',
    '0.00',
    '-1.00',
    '0.00',
  ]);
  await print.close();

  // Pair two browser pages on the local preview server, then revoke the link.
  await page.keyboard.press('r');
  await page.waitForFunction(() => document.querySelector('[data-remote-link]')?.value);
  const remote = await page.context().newPage();
  await remote.goto(await page.locator('[data-remote-link]').inputValue());
  await remote.locator('[data-remote-action="next"]').click();
  await ready(2, '0.00');
  await page.locator('[data-remote-end]').click();
  await remote.waitForSelector('[data-remote-action="next"]:disabled');
  await remote.close();
  console.log('Passed example, replay, layout, presenter, print pages and local pairing');
});
