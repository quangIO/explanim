import type { Scene } from '../../src/core/types.js';
import { createSceneFrame, createCellStrip, createSlide } from '../../src/authoring/index.js';
import type { SceneFrameTheme } from '../../src/authoring/index.js';

// A different brand and subject, using only the public framework.
const theme: SceneFrameTheme = {
  layout: { x: 96, width: 1088, chapterY: 80, titleY: 120, captionY: 195 },
  styles: {
    chapter: { fontFamily: 'serif', fontSize: '20px', color: '#58606c' },
    title: { fontFamily: 'serif', fontSize: '48px', color: '#182832' },
    caption: { fontFamily: 'serif', fontSize: '26px', color: '#58606c' },
  },
};

/** Mount on a light stage. Add a fresh instance to any Deck's scene list. */
export function createObservationScene(): Scene {
  return createSlide({
    id: 'observation-example',
    title: 'Evidence before conclusions',
    notes: 'An observation supplies the report; never reveal the answer before its evidence.',
    setup(ctx) {
      const frame = createSceneFrame({
        mount: ctx.stage.dom,
        theme,
        chapter: '01 / Observations',
        title: 'Let the evidence travel',
        caption: 'The report has no value until a reading arrives.',
      });
      const row = (x: number, key: string, value: string, label: string) =>
        createCellStrip({
          mount: ctx.stage.svg,
          x,
          y: 330,
          items: [{ key, value, label }],
          cell: { width: 240, height: 96, gap: 24, valueY: 62, labelY: 137 },
          style: {
            root: { 'font-family': 'serif' },
            outline: { fill: '#fff', stroke: '#8796a0', 'stroke-width': 2 },
            value: { fill: '#166858', 'font-size': 38 },
            label: { fill: '#58606c', 'font-size': 24 },
          },
        });
      const observation = row(220, 'observed', '?', 'Thermometer');
      const report = row(820, 'reported', '?', 'Report');
      return { frame, observation, report };
    },
    caption: (model) => model.frame.caption,
    beats: [
      {
        id: 'observe',
        caption: 'The thermometer supplies the observation.',
        animate(ctx, { observation }) {
          ctx.tl.call(() => observation.cell('observed').update({ value: '22 °C' }));
        },
      },
      {
        id: 'report',
        caption: 'The report copies that same observation.',
        animate(ctx, { observation, report }) {
          ctx.motion.copyText({
            source: observation.cell('observed').value,
            target: report.cell('reported').value,
            viaY: 535,
            duration: 1.2,
          });
        },
      },
    ],
    dispose({ frame, observation, report }) {
      frame.destroy();
      observation.destroy();
      report.destroy();
    },
  });
}
