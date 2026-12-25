import { gsap } from 'gsap';
import { svgEl } from '../../src/core/dom.js';
import { bindContent, createLabeledBox, connectAnchors } from '../../src/authoring/index.js';
import { addStep, createBeats, createModelMotion } from '../../src/motion/index.js';
import { bindMath, defineMathTerms, fraction, mathFrame } from '../../src/math/index.js';

import { setMath } from '../../src/math/render.js';

export function checkComposition(reduced: boolean) {
  const mount = document.createElement('div');
  document.body.append(mount);
  const svg = svgEl('svg', { viewBox: '0 0 600 300', width: 600, height: 300 });
  mount.append(svg);
  const left = svgEl('g', { transform: 'translate(20,10) scale(2)' });
  const right = svgEl('g', { transform: 'translate(310,10)' });
  const wires = svgEl('g', { transform: 'translate(5,2)' });
  svg.append(left, right, wires);
  const a = createLabeledBox({
    mount: left,
    bounds: { x: 0, y: 0, w: 80, h: 40 },
    labels: [{ key: 'title', x: 40, y: 24, text: 'A' }],
  });
  const b = createLabeledBox({ mount: right, bounds: { x: 0, y: 0, w: 100, h: 80 }, labels: [] });
  const wire = connectAnchors({ mount: wires, from: a.anchor('right'), to: b.anchor('left') });
  const initialPath = wire.element.getAttribute('d');
  const label = a.part('title');
  const caption = document.createElement('div'),
    equation = document.createElement('div');
  mount.append(caption, equation);
  caption.style.opacity = '0';
  equation.style.opacity = '0';
  let formats = 0;
  const binding = bindContent(
    caption,
    (value: number) => {
      formats++;
      return `<b>${Math.floor(value)}</b>`;
    },
    'html',
  );
  binding.update(1);
  const contentNode = caption.firstChild;
  const formula = bindMath(equation);
  setMath(equation, 'x+1');
  const mathNode = equation.firstElementChild;
  const observer = new MutationObserver(() => {});
  observer.observe(mount, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  binding.update(1);
  binding.update(1.2);
  formula.update('x+1');
  setMath(equation, 'x+1');
  const writes = observer.takeRecords().length;
  observer.disconnect();
  const bindingChecks = {
    writes,
    formats,
    stable: contentNode === caption.firstChild && mathNode === equation.firstElementChild,
    hidden: caption.style.opacity === '0' && equation.style.opacity === '0',
    sharedMathBinding: bindMath(equation) === formula,
  };
  const timeline = gsap.timeline({ paused: true });
  const duration = reduced ? 0.001 : 1;
  const frames: { width: number; tiny: number; path: string | null }[] = [];
  const model = createModelMotion({
    timeline,
    initial: { width: 80, tiny: 1e-12 },
    reduced,
    render: (state) => {
      a.outline.setAttribute('width', String(state.width));
      label.setAttribute('x', String(state.width / 2));
      wire.update();
      frames.push({ ...state, path: wire.element.getAttribute('d') });
    },
  });
  model.to({ width: 100, tiny: 3e-12 }, { duration: 1, ease: 'none', at: duration });
  model.to({ width: 120, tiny: 5e-12 }, { duration: 1, ease: 'none' });
  const samples = [0, 1, 1.5, 2, 2.5, 3, 1.5, 0, 3].map((position) => {
    timeline.time(position * duration, false);
    return { position, ...frames.at(-1), labelX: +label.getAttribute('x')! };
  });
  const beatsTimeline = gsap.timeline({ paused: true });
  const beats = createBeats(beatsTimeline);
  const state = { x: 0, y: 0 };
  const entries: number[] = [];
  addStep(beatsTimeline, 0, 0);
  beats.add(
    1,
    () => {
      entries.push(1);
    },
    (tl) => {
      beats.parallel(
        (at) => {
          tl.to(state, { x: 10, duration: 0.3, ease: 'none' }, at);
        },
        (at) => {
          tl.to(state, { y: 20, duration: 0.5, ease: 'none' }, at);
        },
      );
    },
  );
  beats.add(
    2,
    () => {
      entries.push(2);
    },
    (tl) => {
      tl.to(state, { x: 30, duration: 0.2 });
    },
  );
  const beatLabels = { ...beatsTimeline.labels };
  beatsTimeline.seek('step1', false);
  const first = { x: state.x, y: state.y };
  beatsTimeline.seek('step2', false);
  const second = { x: state.x, y: state.y };
  const algebra = defineMathTerms({ left: 'x', numerator: 'S', denominator: 'S' });
  const actual = algebra.frame((t) =>
    fraction(t.cancel('numerator') + t('left'), t.cancel('denominator')),
  );
  const expected = mathFrame(
    (t) =>
      String.raw`\frac{\cancel{${t('numerator', 'S')}}${t('left', 'x')}}{\cancel{${t('denominator', 'S')}}}`,
  );
  let invalid = 0;
  for (const check of [
    () => a.part('missing'),
    () => a.anchor('left', 2),
    () => algebra.frame((t) => t('left') + t('left')),
    () => model.to({ width: NaN }),
    () => model.to({ width: 130 }, { at: 0 }),
    () =>
      beats.add(
        2,
        () => {},
        () => {},
      ),
  ]) {
    try {
      check();
    } catch {
      invalid++;
    }
  }
  const surviving = svgEl('circle');
  svg.append(surviving);
  model.destroy();
  a.destroy();
  try {
    a.anchor('right')(svg);
  } catch {
    invalid++;
  }
  try {
    model.to({ width: 3 });
  } catch {
    invalid++;
  }
  const cleanup =
    surviving.isConnected && !a.element.isConnected && timeline.getChildren().length === 0;
  timeline.kill();
  beatsTimeline.kill();
  b.destroy();
  wire.destroy();
  mount.remove();
  return {
    initialPath,
    bindingChecks,
    samples,
    beatLabels,
    first,
    second,
    entries,
    invalid,
    cleanup,
    exactMath:
      actual.tex === expected.tex &&
      JSON.stringify([...actual.terms]) === JSON.stringify([...expected.terms]),
  };
}
