import { mountDeck, createSlide, carry, svgEl, type MountedDeck } from '../../src/index.js';

let disposed = 0;
const scene = (id: string, start: number) =>
  createSlide({
    id,
    title: id,
    setup(ctx) {
      ctx.own({
        destroy() {
          disposed++;
        },
      });
      const group = carry(svgEl('g'), 'marker', { retain: true });
      group.append(svgEl('circle', { r: 14, fill: '#abcdef' }));
      ctx.stage.svg.append(group);
      const motion = ctx.motion.model({ x: start }, ({ x }) =>
        group.setAttribute('transform', `translate(${x} 100)`),
      );
      return { motion };
    },
    beats: [
      {
        id: 'move',
        animate(_ctx, m) {
          m.motion.to({ x: start + 100 }, { duration: 0.4, ease: 'none' });
        },
      },
    ],
  });
const mount = document.createElement('div');
mount.className = 'stage-mount';
mount.style.cssText = 'position:relative;width:800px;height:450px';
document.body.append(mount);
let latest: unknown;
const session = mountDeck(
  mount,
  [
    scene('first', 20),
    scene('second', 220),
    createSlide({
      id: 'broken',
      title: 'Broken',
      setup() {
        throw new Error('expected fixture failure');
      },
      beats: [],
    }),
  ],
  {
    debug: true,
    tools: false,
    buttons: false,
    navigation: false,
    syncHash: false,
    globalProgress: false,
    reduced: false,
    onTransition(report) {
      latest = report;
    },
  },
);
declare global {
  interface Window {
    dxFixture: {
      session: MountedDeck;
      mount: HTMLElement;
      disposed: () => number;
      report: () => unknown;
    };
  }
}
window.dxFixture = { session, mount, disposed: () => disposed, report: () => latest };
