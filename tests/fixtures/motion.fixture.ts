import { gsap } from 'gsap';
import { carry, reveal, createPathMotion, createRetainedSvg } from '../../src/motion/index.js';
import { createMathView, fitMathRows, mathFrame, richLabel } from '../../src/math/index.js';

import { svgEl } from '../../src/core/dom.js';
import { checkAuthoringPatterns } from './authoringPatterns.fixture.js';
import { checkVisualPatterns } from './visualPatterns.fixture.js';
import { checkAuthoring } from './authoring.fixture.js';
import { checkTextBoxes, finishTextBoxes } from './textBox.fixture.js';
import {
  checkTransitionInk,
  checkRetainedResize,
  checkDelayedConnector,
  checkSnapshotIsolation,
  checkAutomaticSvgRetention,
} from './transition.fixture.js';
import { checkComposition } from './composition.fixture.js';

const mount = document.createElement('div');
Object.assign(mount.style, {
  position: 'absolute',
  left: '43px',
  top: '29px',
  width: '800px',
  height: '600px',
  transformOrigin: '0 0',
});
document.body.append(mount);
const svg = svgEl('svg', { viewBox: '0 0 800 300', width: 800, height: 300 });
mount.append(svg);
const path = svgEl('path', {
  d: 'M20,40 H200 Q240,40 240,80 V160 H500',
  fill: 'none',
  stroke: 'black',
});
const actor = svgEl('g');
actor.append(svgEl('circle', { r: 6, fill: 'red' }));
svg.append(path, actor);
const tl = gsap.timeline({ paused: true });
const states: unknown[] = [];
const motion = createPathMotion({
  path,
  actor,
  trace: path,
  timeline: tl,
  milestones: [
    { x: 120, y: 40 },
    { x: 240, y: 100, after: 8 },
    { x: 400, y: 160 },
  ],
  onUpdate: (frame) => states.push(frame),
});
motion.to(1, { duration: 1, at: 0.5 });
const incoming = document.createElement('span');
incoming.textContent = 'new fact';
mount.append(incoming);
reveal(tl, incoming, { at: 0.75, duration: 0.25 });
const copied = document.createElement('span');
carry(copied, 'copy', { source: 'original', delay: 0.2 });
mount.append(copied);
const eq = mathFrame((t) => String.raw`${t('lhs', 'y')}=\frac{${t('x', 'x+1')}}{${t('s', 'S')}}`);
const a = createMathView({
  mount,
  x: 30,
  y: 340,
  width: 250,
  height: 100,
  visible: true,
  rows: [{ role: 'main', tex: eq.tex, y: 0, height: 100, fontSize: 36, focus: ['x'] }],
});
const b = createMathView({
  mount,
  x: 360,
  y: 340,
  width: 380,
  height: 100,
  rows: [
    {
      role: 'main',
      tex: String.raw`x+y+z+u+v+w=\frac{123456789}{S}`,
      y: 0,
      height: 100,
      fontSize: 36,
    },
  ],
});
await document.fonts.ready;
const fontSize = fitMathRows([a.rows.main!, b.rows.main!]);
Object.assign(window, {
  motionFixture: {
    authoring: checkAuthoring,
    textBoxes: checkTextBoxes,
    finishTextBoxes,
    authoringPatterns: checkAuthoringPatterns,
    visualPatterns: checkVisualPatterns,
    composition: checkComposition,
    /** How much of a line of prose and math lies left of the point it is anchored to. */
    richLabels: () =>
      (['start', 'middle', 'end'] as const).map((anchor) => {
        const label = richLabel({ element: svg }, String.raw`shift $\Delta$ by`, { anchor });
        const { x, width } = label.set(String.raw`a shift of $\Delta = 5$`).element.getBBox();
        label.element.remove();
        return -x / width;
      }),
    retained: (reduced: boolean) => {
      const context = createRetainedSvg({
        mount: svg,
        nodes: {
          label: { tag: 'text', attributes: { x: 30, y: 230 }, text: 'completed context' },
        },
      });
      const reading = createRetainedSvg({
        mount: svg,
        nodes: {
          rule: { tag: 'path', attributes: { d: 'M30,250 H180', stroke: 'black' } },
          label: { tag: 'text', attributes: { x: 30, y: 270 }, text: 'last measurement' },
        },
      });
      const incoming = createRetainedSvg({
        mount: svg,
        nodes: { label: { tag: 'text', text: 'new context' } },
      });
      const label = context.node('label'),
        textNode = label.firstChild,
        rule = reading.node('rule');
      const observer = new MutationObserver(() => {});
      observer.observe(context.element, {
        subtree: true,
        attributes: true,
        childList: true,
        characterData: true,
      });
      for (let i = 0; i < 5; i++) {
        context.update('label', { attributes: { x: 30, y: 230 }, text: 'completed context' });
        context.setOpacity(1);
      }
      const redundantWrites = observer.takeRecords().length;
      observer.disconnect();
      const visibility = { retirement: 0 },
        sampling = { progress: 0 };
      const timeline = gsap.timeline({ paused: true }),
        duration = reduced ? 0.001 : 1;
      reveal(timeline, incoming.element, { at: duration / 2, duration: duration / 2 });
      timeline.to(
        visibility,
        {
          retirement: 1,
          duration,
          ease: 'none',
          onUpdate: () => context.setOpacity(1 - visibility.retirement),
        },
        0,
      );
      timeline.to(
        sampling,
        {
          progress: 1,
          duration,
          ease: 'none',
          onUpdate: () => {
            // Geometry/text updates continue throughout retirement and replay.
            context.update('label', {
              attributes: { x: 30 + 20 * sampling.progress },
              text: 'completed context',
            });
            reading.update('rule', {
              attributes: { d: `M30,250 H${180 + sampling.progress * 40}` },
            });
            incoming.update('label', { attributes: { x: 40 * sampling.progress } });
          },
        },
        0,
      );
      const samples = [0, 0.25, 0.5, 0.75, 1, 0.4, 0, 1].map((progress) => {
        timeline.time(progress * duration, false);
        return {
          progress,
          context: +getComputedStyle(context.element).opacity,
          reading: +getComputedStyle(reading.element).opacity,
          incoming: +getComputedStyle(incoming.element).opacity,
          stable:
            context.node('label') === label &&
            label.firstChild === textNode &&
            reading.node('rule') === rule,
          x: +label.getAttribute('x')!,
          path: rule.getAttribute('d'),
        };
      });
      context.update('label', { text: 'updated after retirement' });
      const hiddenAfterUpdate = getComputedStyle(context.element).opacity;
      context.element.replaceChildren();
      let rejectsDetached = false;
      try {
        context.update('label', { text: 'invalid' });
      } catch {
        rejectsDetached = true;
      }
      timeline.kill();
      context.destroy();
      incoming.destroy();
      const siblingRetained = reading.element.isConnected;
      reading.destroy();
      let rejectsDestroyed = false;
      try {
        reading.update('label', { text: 'invalid' });
      } catch {
        rejectsDestroyed = true;
      }
      return {
        samples,
        redundantWrites,
        hiddenAfterUpdate,
        rejectsDetached,
        rejectsDestroyed,
        siblingRetained,
      };
    },
    transitionInk: checkTransitionInk,
    transitionResize: checkRetainedResize,
    transitionDelays: checkDelayedConnector,
    snapshotIsolation: checkSnapshotIsolation,
    automaticSvgRetention: checkAutomaticSvgRetention,
    seek: (t: number) => tl.time(t, false),
    state: () => ({
      frame: states.at(-1),
      transform: actor.getAttribute('transform'),
      dash: Number(path.style.strokeDashoffset),
      length: motion.length,
      opacity: Number(incoming.style.opacity),
    }),
    set: (p: number) => motion.set(p),
    scale: (factor: number) => {
      mount.style.transform = `scale(${factor})`;
    },
    checkViews: () => ({
      fontSize,
      sizes: [a.rows.main!.style.fontSize, b.rows.main!.style.fontSize],
      overflow: [a.rows.main!, b.rows.main!].some(
        (row) =>
          row.firstElementChild!.getBoundingClientRect().width >
          row.getBoundingClientRect().width + 0.1,
      ),
      focused: [...a.element.querySelectorAll('path')].map((el) => el.style.opacity),
      source: copied.dataset.continuitySource,
      delay: copied.dataset.continuityDelay,
    }),
    dispose: () => {
      const childrenBefore = tl.getChildren().length;
      motion.destroy();
      a.destroy();
      b.destroy();
      let rejects = false;
      try {
        motion.to(1);
      } catch {
        rejects = true;
      }
      return {
        rejects,
        childrenBefore,
        childrenAfter: tl.getChildren().length,
        actorRetained: actor.isConnected,
        viewsRemoved: !a.element.isConnected && !b.element.isConnected,
      };
    },
    facing: () => {
      const turn = svgEl('path', { d: 'M0,0 H120 V80 H0' }),
        sprite = svgEl('g');
      svg.append(turn, sprite);
      const timeline = gsap.timeline({ paused: true });
      const m = createPathMotion({
        path: turn,
        actor: sprite,
        timeline,
        orientation: 'horizontal',
      });
      const matrices = [0, 1, 0].map((progress) => {
        m.set(progress);
        const matrix = sprite.transform.baseVal.consolidate()!.matrix;
        return { a: matrix.a, b: matrix.b, c: matrix.c, d: matrix.d };
      });
      m.destroy();
      timeline.kill();
      turn.remove();
      sprite.remove();
      return matrices;
    },
    reduced: () => {
      const timeline = gsap.timeline({ paused: true });
      const other = svgEl('g');
      svg.append(other);
      let end = false;
      const m = createPathMotion({
        path,
        actor: other,
        timeline,
        reduced: true,
        onUpdate: (s) => {
          end = s.finished;
        },
      });
      m.to(1, { duration: 10 });
      timeline.time(timeline.duration(), false);
      const result = { duration: timeline.duration(), end };
      m.destroy();
      timeline.kill();
      other.remove();
      return result;
    },
  },
});
