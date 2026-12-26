import assert from 'node:assert/strict';
import { runFixture } from './harness.mjs';

await runFixture('motion', async (page) => {
  await page.waitForFunction(() => window.motionFixture);
  const isolation = await page.evaluate(() => window.motionFixture.snapshotIsolation());
  assert.ok(isolation.error < 0.1, 'An isolated inline value keeps its measured position');
  assert.equal(
    isolation.copiedUnrelated,
    false,
    'A carried word does not duplicate unrelated absolute panels',
  );
  assert.deepEqual(isolation.pixel, [255, 0, 0, 255]);
  assert.equal(isolation.localized, true);
  assert.equal(isolation.inert, true);
  const authoring = await page.evaluate(() => window.motionFixture.authoring());
  assert.equal(authoring.literal, '<b>literal</b>');
  assert.equal(authoring.literalChildren, 0);
  assert.equal(authoring.rich, 'authored');
  assert.equal(authoring.zeroWidth, '0px');
  assert.equal(authoring.note, 'literal < & >');
  assert.equal(authoring.ambiguousRejected, true);
  assert.equal(
    authoring.retained,
    true,
    'Updating component content keeps node identity and retired visibility',
  );
  assert.deepEqual(authoring.geometry, {
    row: ['190', '155'],
    nextRowY: '190',
    label: ['380', '145'],
    bounds: ['20', '170'],
  });
  assert.ok(authoring.forward.startsWith('M280,140 L320,140 '));
  assert.ok(authoring.reverse.startsWith('M320,140 L280,140 '));
  assert.equal(
    authoring.collapsed,
    'M3,4 L3,4 M3,4 L3,4 L3,4',
    'Collapsed arrows cannot leave orphan heads',
  );
  assert.deepEqual(authoring.labels, { step0: 0, step1: 0.001, step2: 0.02, step3: 0.021 });
  assert.deepEqual(authoring.seekTimes, [0.021, 0, 0.02, 0.001, 0.021]);
  assert.equal(authoring.rejected, 4);
  assert.equal(authoring.labelsUnchanged, true);
  assert.equal(authoring.ownedCleanup, true);
  const anchored = await page.evaluate(() => window.motionFixture.richLabels());
  for (const [i, share] of [0, 0.5, 1].entries())
    assert.ok(Math.abs(anchored[i] - share) < 0.02, `Rich label ${i} hangs at ${anchored[i]}`);
  const textBoxes = await page.evaluate(() => window.motionFixture.textBoxes());
  assert.ok(textBoxes.maxMotionError < 0.01, 'Cell text drifted while its box moved');
  assert.equal(textBoxes.invalid, 3);
  assert.equal(textBoxes.owned, true);
  assert.equal(textBoxes.copy.uncommitted, true);
  assert.equal(textBoxes.copy.value, '=');
  assert.ok(textBoxes.copy.landingError < 0.01, 'Copied text jumped at publication');
  assert.ok(textBoxes.copy.centerError < 0.01);
  assert.equal(textBoxes.lateFont.status, 'loaded');
  assert.ok(textBoxes.lateFont.error < 0.01, 'Late font loading left stale cell metrics');
  assert.equal(textBoxes.explicitBaseline, '21');
  const rasterPng = (await page.screenshot()).toString('base64');
  const raster = await page.evaluate(
    async ({ png, cases }) => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + png;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      const scale = image.naturalWidth / innerWidth;
      return cases.map(({ key, bounds: b }) => {
        const left = Math.ceil(b.x * scale),
          top = Math.ceil(b.y * scale),
          width = Math.floor(b.width * scale),
          height = Math.floor(b.height * scale);
        const pixels = ctx.getImageData(left, top, width, height).data;
        let first = Infinity,
          last = -Infinity;
        for (let y = 0; y < height; y++)
          for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4;
            if (pixels[i] > 150 && pixels[i + 1] < 100 && pixels[i + 2] < 100) {
              first = Math.min(first, y);
              last = Math.max(last, y);
            }
          }
        return {
          key,
          ink: Number.isFinite(first),
          error: Math.abs((top + (first + last + 1) / 2) / scale - (b.y + b.height / 2)),
        };
      });
    },
    { png: rasterPng, cases: textBoxes.raster },
  );
  for (const cell of raster)
    assert.ok(
      cell.ink && cell.error <= 1.25,
      `Painted cell ${cell.key} is ${cell.error}px off center`,
    );
  await page.evaluate(() => window.motionFixture.finishTextBoxes());
  for (const reduced of [false, true]) {
    const visual = await page.evaluate((r) => window.motionFixture.visualPatterns(r), reduced);
    assert.equal(visual.invalid, 5);
    assert.equal(visual.atomic, true);
    assert.equal(visual.clipsDistinct, true);
    assert.equal(visual.borderLast, true);
    assert.deepEqual(visual.project, { x: 170, y: 210 });
    assert.equal(visual.isolated, true);
    assert.equal(visual.clean, true);
    assert.deepEqual(visual.exampleResult, { steps: 3, mathErrors: 0, visibleEquations: 1 });
    assert.deepEqual(visual.states[0], visual.states[4]);
    assert.deepEqual(visual.states[2], visual.states[5]);
    for (const state of visual.states) {
      assert.equal(state.stable, true);
      assert.equal(state.width, 144);
      assert.ok(Math.abs(state.gridX - (20 - ((state.x - 20) / 36) * 10)) < 1e-8);
    }
    const result = await page.evaluate((r) => window.motionFixture.authoringPatterns(r), reduced);
    assert.equal(result.literalTitle, 'Keep <the evidence>');
    assert.equal(result.titleChildren, 0);
    assert.deepEqual(result.roles, ['title', 'caption', 'chapter-01-Observations']);
    assert.equal(result.stable, true);
    assert.equal(result.invalid, 3);
    assert.equal(result.atomicInvalid, true);
    assert.equal(result.cleanup, true);
    assert.deepEqual(result.exampleResult, { before: '?', after: '22 °C', steps: 3 });
    assert.equal(result.exampleClean, true);
    assert.equal(
      result.publicationBeforeOtherAnimationEnds,
      true,
      'Explicit copy timing must not wait for unrelated timeline actions',
    );
    assert.equal(result.targetOwnOpacity, '1');
    assert.equal(result.targetParentOpacity, '0.45');
    assert.deepEqual(
      result.sourceLift,
      { during: 'hidden', after: 'visible', priority: 'important' },
      'Disposal restores lifted source visibility exactly',
    );
    assert.equal(result.samples[2].target, '?', 'No publication before the observation travels');
    assert.equal(
      result.samples[2].copy,
      '',
      'Do not capture future source values during construction',
    );
    assert.equal(result.samples[3].copy, '22 °C', 'Read source content at departure');
    assert.ok(
      result.samples[3].startError < 0.001,
      'Copy starts at the actual transformed source baseline',
    );
    assert.ok(
      Math.abs(result.samples[3].alpha - 0.7) < 0.001,
      'A copied dimmed source must not flash brighter at departure',
    );
    assert.ok(
      result.samples.at(-1).endError < 0.001,
      'Copy lands at the actual transformed target baseline',
    );
    assert.equal(result.samples.at(-1).target, '22 °C');
    assert.equal(result.samples.at(-1).alpha, 0);
    for (const sample of result.samples)
      assert.ok(Math.abs(sample.ratio - 1) < 0.001, 'Copied glyphs retain their proportions');
  }
  const automatic = await page.evaluate(() => window.motionFixture.automaticSvgRetention());
  assert.ok(
    automatic.available && automatic.same && automatic.automatic,
    'Matching visible SVG paint is retained across different local clip IDs and hidden annotations',
  );
  assert.ok(
    automatic.changedClip && automatic.changedColor && automatic.outerClipRejected,
    'Changed clip geometry and computed paint must not be treated as identical',
  );
  assert.ok(
    automatic.rejected && automatic.rejectedDecision,
    'A retain assertion must not hide changed internal SVG geometry',
  );
  assert.ok(
    automatic.samples > 10 && automatic.minimum >= 0.999,
    `Automatic retained SVG stays fully opaque: ${JSON.stringify(automatic)}`,
  );
  const widths = await page.evaluate(() => window.motionFixture.transitionResize());
  assert.ok(
    widths.length > 10 && widths.some((w) => w > 200 && w < 220),
    'Changed graphic bounds must interpolate',
  );
  assert.ok(
    widths.every((w, i) => !i || Math.abs(w - widths[i - 1]) < 14),
    'Changed graphic bounds must not snap at landing',
  );
  const delayed = await page.evaluate(() => window.motionFixture.transitionDelays());
  const held = delayed.filter((f) => f.elapsed > 0.08 && f.elapsed < 0.22);
  assert.ok(
    held.length > 2 && held.every((f) => Math.abs(f.shift) < 0.01),
    'A delayed outline must remain at its starting bounds',
  );
  assert.ok(
    delayed.length > 20 && delayed.every((f) => f.error < 0.6),
    'Connectors follow independently delayed box borders',
  );
  for (const [retain, scale] of [
    [true, 1],
    [false, 1],
    [true, 0.5],
    [true, 1.5],
  ]) {
    const { samples, labels, geometry } = await page.evaluate(
      ([retain, scale]) => window.motionFixture.transitionInk(retain, scale),
      [retain, scale],
    );
    assert.ok(samples.length > 10);
    for (const frame of samples) {
      assert.ok(frame.hidden < 0.001, 'Graphic handoffs must never reveal hidden labels');
      assert.ok(frame.dim <= 0.301, 'Graphic handoffs must preserve dimmed-label opacity');
      assert.ok(
        frame.reading > 0.999,
        `Unchanged child labels must stay visible while their graphic changes: ${JSON.stringify({ retain, scale, frame, geometry })}`,
      );
      assert.ok(frame.dim > 0.299, 'Dimmed unchanged child labels must stay continuously dimmed');
    }
    for (const result of labels) {
      assert.ok(result.samples.length > 10);
      const direction = Math.sign(result.to - result.from);
      for (let i = 0; i < result.samples.length; i++) {
        const frame = result.samples[i],
          previous = result.samples[i - 1];
        assert.ok(
          frame.alpha >= 0.299 && frame.alpha <= 1.001,
          `Inherited dimming must not blink or brighten: ${JSON.stringify({ from: result.from, to: result.to, i, frame, samples: result.samples })}`,
        );
        if (previous) {
          assert.ok(
            direction * (frame.alpha - previous.alpha) >= -0.002,
            'Retained label dimming/relighting is monotonic',
          );
          assert.ok(
            frame.height >= previous.height - 0.02,
            'Uniform label scale must not squash or shrink during handoff',
          );
          assert.ok(
            Math.abs(frame.alpha - previous.alpha) < 0.2,
            'Inherited dimming must interpolate instead of snapping at landing',
          );
        }
      }
      assert.ok(Math.abs(result.samples.at(-1).alpha - result.to) < 0.001);
    }
  }
  for (const reduced of [false, true]) {
    const composition = await page.evaluate(
      (reduced) => window.motionFixture.composition(reduced),
      reduced,
    );
    assert.ok(
      composition.initialPath.startsWith('M175,48 L305,48 '),
      'Anchors resolve ancestor transforms into the connector space',
    );
    assert.deepEqual(composition.bindingChecks, {
      writes: 0,
      formats: 2,
      stable: true,
      hidden: true,
      sharedMathBinding: true,
    });
    for (const sample of composition.samples) {
      const progress = Math.max(0, Math.min(2, sample.position - 1));
      assert.ok(
        Math.abs(sample.width - (80 + 20 * progress)) < 1e-8,
        'Model geometry follows seeking in both directions',
      );
      assert.ok(
        Math.abs(sample.tiny - (1e-12 + 2e-12 * progress)) < 1e-24,
        'Tiny residuals are not rounded away',
      );
      assert.equal(sample.labelX, sample.width / 2);
      const start = sample.path
        .match(/^M([^,]+),([^ ]+)/)
        .slice(1)
        .map(Number);
      assert.ok(
        Math.abs(start[0] - (15 + 2 * sample.width)) < 1e-7 && Math.abs(start[1] - 48) < 1e-7,
        'Connector remains attached during model motion',
      );
    }
    assert.deepEqual(composition.beatLabels, { step0: 0, step1: 0.501, step2: 0.702 });
    assert.deepEqual(composition.first, { x: 10, y: 20 });
    assert.deepEqual(composition.second, { x: 30, y: 20 });
    assert.deepEqual(composition.entries, [1, 2]);
    assert.equal(composition.invalid, 8);
    assert.equal(
      composition.exactMath,
      true,
      'Math authoring preserves markup and semantic identities exactly',
    );
    assert.equal(composition.cleanup, true);
    const retained = await page.evaluate(
      (reduced) => window.motionFixture.retained(reduced),
      reduced,
    );
    assert.equal(
      retained.redundantWrites,
      0,
      'Unchanged content must not rebuild text or rewrite attributes',
    );
    for (const frame of retained.samples) {
      assert.ok(
        Math.abs(frame.context - (1 - frame.progress)) < 1e-6,
        'Retirement is seekable and independent of sampling',
      );
      assert.equal(
        frame.reading,
        1,
        'Sampling content updates cannot reset retained measurement opacity',
      );
      if (frame.progress <= 0.5)
        assert.equal(
          frame.incoming,
          0,
          'Content patches cannot flash a delayed retained reveal early',
        );
      if (frame.progress === 1)
        assert.equal(frame.incoming, 1, 'Retained SVG interoperates with shared reveal');
      assert.equal(
        frame.stable,
        true,
        'Group, shape, text element and unchanged text node retain identity',
      );
      assert.ok(
        Math.abs(frame.x - (30 + 20 * frame.progress)) < 1e-6,
        'Geometry still updates while its owner retires',
      );
    }
    assert.equal(
      retained.hiddenAfterUpdate,
      '0',
      'Updating retired content cannot flash it back on',
    );
    assert.equal(
      retained.rejectsDetached,
      true,
      'Detached retained nodes fail visibly at the update boundary',
    );
    assert.equal(retained.rejectsDestroyed, true, 'Disposed renderers reject updates');
    assert.equal(retained.siblingRetained, true, 'Destroy removes only the owned group');
  }
  for (const scale of [1, 0.61]) {
    await page.evaluate((scale) => window.motionFixture.scale(scale), scale);
    for (const t of [0, 0.2, 0.5, 0.6, 0.74, 0.9, 1, 1.25, 1.5, 0.6, 0, 1.5]) {
      const s = await page.evaluate((t) => {
        window.motionFixture.seek(t);
        return window.motionFixture.state();
      }, t);
      const expected = Math.max(0, Math.min(1, t - 0.5));
      assert.ok(
        Math.abs(s.frame.progress - expected) < 1e-5,
        'Path seeks and replays at constant speed',
      );
      assert.ok(
        Math.abs(s.dash - (1 - expected) * s.length) < 0.01,
        'Trace stays attached to traveller',
      );
      assert.equal(s.frame.reached, s.frame.passed.filter(Boolean).length);
      assert.equal(s.frame.finished, expected === 1);
      if (t < 0.75) assert.equal(s.opacity, 0, 'Delayed content never flashes early');
    }
    const views = await page.evaluate(() => window.motionFixture.checkViews());
    assert.equal(views.overflow, false, 'Math fits without clipping');
    assert.equal(views.sizes[0], views.sizes[1], 'Related equations retain a shared size');
    assert.ok(
      views.focused.includes('1') && views.focused.includes('0.38'),
      'Focus retains context',
    );
    assert.equal(views.source, 'original');
    assert.equal(views.delay, '0.2');
  }
  const facing = await page.evaluate(() => window.motionFixture.facing());
  assert.deepEqual(
    facing,
    [
      { a: 1, b: 0, c: 0, d: 1 },
      { a: -1, b: 0, c: 0, d: 1 },
      { a: 1, b: 0, c: 0, d: 1 },
    ],
    'Upright sprites mirror horizontally on the return row, including replay',
  );
  const reduced = await page.evaluate(() => window.motionFixture.reduced());
  assert.equal(reduced.end, true);
  assert.equal(reduced.duration, 0.001);
  const cleanup = await page.evaluate(() => window.motionFixture.dispose());
  assert.equal(cleanup.rejects, true);
  assert.equal(cleanup.actorRetained, true);
  assert.equal(cleanup.viewsRemoved, true);
  assert.equal(
    cleanup.childrenBefore - cleanup.childrenAfter,
    1,
    'Cleanup kills only owned motion',
  );
});
