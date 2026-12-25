import type { Scene } from '../../src/core/types.js';
import { svgEl } from '../../src/core/dom.js';
import {
  createSlide,
  createSceneFrame,
  createCellStrip,
  createCellRange,
  createSvgViewport,
  createSvgGrid,
} from '../../src/authoring/index.js';
import { mathFrame, createSlideMath } from '../../src/math/index.js';

/** A second subject and brand using the same viewport, window and math APIs. */
export function createWindowedMeasurementScene(): Scene {
  return createSlide({
    id: 'windowed-measurement-example',
    title: 'A moving measurement',
    async setup(ctx) {
      const frame = createSceneFrame({
        mount: ctx.stage.dom,
        theme: {
          layout: { x: 96, width: 1088, chapterY: 80, titleY: 120, captionY: 195 },
          styles: {
            chapter: { fontFamily: 'serif', fontSize: '20px', color: '#58606c' },
            title: { fontFamily: 'serif', fontSize: '48px', color: '#182832' },
            caption: { fontFamily: 'serif', fontSize: '26px', color: '#58606c' },
          },
        },
        chapter: '01 / Sampling',
        title: 'Choose the data before calculating',
        caption: 'The window contains two measurements.',
      });
      const strip = createCellStrip({
        mount: ctx.stage.svg,
        x: 220,
        y: 280,
        items: ['2', '4', '6', '8', '10'].map((value, i) => ({ key: String(i), value })),
        cell: { width: 80, height: 56, gap: 0, valueY: 37 },
        style: {
          outline: { fill: '#fff', stroke: '#9aabb5' },
          value: { fill: '#234', 'font-family': 'serif', 'font-size': 28 },
        },
      });
      const range = createCellRange({
        mount: ctx.stage.svg,
        x: 220,
        y: 276,
        pitch: 80,
        height: 64,
        start: 0,
        count: 2,
        attributes: { stroke: '#176b5b', 'stroke-width': 2 },
      });
      const viewport = createSvgViewport({
        mount: ctx.stage.svg,
        bounds: { x: 220, y: 405, w: 400, h: 155 },
        clipInset: 1,
        style: { surface: { fill: '#f3f7f8' }, frame: { stroke: '#8296a2', 'stroke-width': 2 } },
      });
      const grid = createSvgGrid({
        mount: viewport.inside,
        bounds: viewport.bounds,
        vertical: { count: 12, origin: 220, step: 40 },
        horizontal: { count: 4, origin: 420, step: 40 },
        style: { vertical: { stroke: '#d8e1e5' }, horizontal: { stroke: '#d8e1e5' } },
      });
      const marker = svgEl('circle', { cx: 320, cy: 482, r: 8, fill: '#176b5b' });
      viewport.inside.append(marker);
      const windowMotion = ctx.motion.model({ start: 0 }, ({ start }) => {
        range.update(start);
        grid.update({ vertical: { origin: 220 - 40 * start, step: 40 } });
        marker.setAttribute('cx', String(320 + 80 * start));
      });
      const frames = [
        mathFrame(
          (t) => String.raw`${t('mean', String.raw`\bar x`)}=\frac{${t('a', 'a')}+${t('b', 'b')}}2`,
        ),
        mathFrame(
          (t) =>
            String.raw`${t('mean', String.raw`\bar x`)}=\frac{${t('a', '4')}+${t('b', '6')}}2=5`,
        ),
      ];
      const equations = await createSlideMath(ctx, {
        frames: frames.map((f) => ({
          x: 690,
          y: 390,
          width: 460,
          height: 160,
          rows: [{ role: 'main', tex: f.tex, y: 0, height: 160, fontSize: 38 }],
        })),
      });
      return { frame, strip, range, viewport, windowMotion, equations };
    },
    caption: (m) => m.frame.caption,
    beats: [
      {
        id: 'choose-window',
        caption: 'Move the window; the measurements stay put.',
        animate(_ctx, m) {
          m.windowMotion.to({ start: 1 }, { duration: 0.7 });
        },
      },
      {
        id: 'calculate',
        caption: 'Use the two selected measurements.',
        animate(ctx, m) {
          ctx.motion.reveal(m.equations.hosts[0]);
          m.equations.move(0, 1, 0.8);
        },
      },
    ],
    dispose(m) {
      m.frame.destroy();
      m.strip.destroy();
      m.range.destroy();
      m.viewport.destroy();
    },
  });
}
