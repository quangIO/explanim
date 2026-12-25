import { gsap } from 'gsap';
import { svgEl } from '../../src/core/dom.js';
import { createSceneFrame, createCellStrip } from '../../src/authoring/index.js';
import { copyText } from '../../src/motion/index.js';

import { createObservationScene } from './observation.js';
import { ortho2D } from '../../src/core/types.js';
import { DEFAULT_STAGE_SIZE } from '../../src/core/size.js';

export function checkAuthoringPatterns(reduced: boolean) {
  const host = document.createElement('div');
  document.body.append(host);
  Object.assign(host.style, {
    position: 'relative',
    width: '520px',
    height: '440px',
    color: '#123',
    background: '#fff',
    fontFamily: 'serif',
  });
  const frame = createSceneFrame({
    mount: host,
    theme: {
      layout: { x: 24, width: 460, chapterY: 12, titleY: 38, captionY: 85 },
      styles: { title: { fontSize: '30px' }, caption: { fontSize: '18px' } },
    },
    chapter: '01 / Observations',
    title: 'Keep <the evidence>',
    caption: 'Copy the reading into the report.',
  });
  const svg = svgEl('svg', { width: 520, height: 440, viewBox: '0 0 520 440' });
  host.append(svg);
  const sourceParent = svgEl('g', { transform: 'translate(20 145) scale(.8)', opacity: 0.7 });
  const targetParent = svgEl('g', { transform: 'translate(330 275) scale(1.1)', opacity: 0.45 });
  svg.append(sourceParent, targetParent);
  const style = {
    outline: { fill: '#fff', stroke: '#789' },
    value: { fill: '#087', style: 'font-size:20px' },
    label: { fill: '#456', style: 'font-size:16px' },
  };
  const source = createCellStrip({
    mount: sourceParent,
    x: 0,
    y: 0,
    items: [{ key: 'temperature', value: '21 °C', label: 'observed' }],
    cell: { width: 120, height: 48, gap: 12, valueY: 30, labelY: 72 },
    style,
  });
  const target = createCellStrip({
    mount: targetParent,
    x: 0,
    y: 0,
    items: [{ key: 'reported', value: '?', label: 'report' }],
    cell: { width: 140, height: 55, gap: 12, valueY: 34, labelY: 78 },
    style: { ...style, value: { fill: '#087', style: 'font-size:26px' } },
  });
  const reading = source.cell('temperature'),
    report = target.cell('reported');
  const readingNode = reading.value,
    roleNode = reading.label;
  const timeline = gsap.timeline({ paused: true });
  const unit = reduced ? 0.001 : 1;
  const unrelated = { progress: 0 };
  timeline.to(unrelated, { progress: 1, duration: 3 * unit }, 0);
  timeline.call(() => reading.update({ value: '22 °C' }), [], 0.2 * unit);
  const flight = copyText({
    timeline,
    mount: svg,
    source: reading.value,
    target: report.value,
    at: 0.4 * unit,
    duration: 0.8,
    reduced,
    viaY: 230,
  });
  // Reduced copies take .001s by contract, independent of the normal .8s.
  const arrival = 0.4 * unit + (reduced ? 0.001 : 0.8);
  const point = (e: SVGTextElement) =>
    new DOMPoint(e.x.baseVal.getItem(0).value, e.y.baseVal.getItem(0).value).matrixTransform(
      e.getScreenCTM()!,
    );
  const distance = (a: DOMPoint, b: DOMPoint) => Math.hypot(a.x - b.x, a.y - b.y);
  const samples = [
    0,
    0.2 * unit,
    0.39 * unit,
    0.4 * unit,
    (arrival + 0.4 * unit) / 2,
    arrival + 0.00001,
  ].map((time) => {
    timeline.time(time, false);
    const m = flight.element.getScreenCTM()!;
    return {
      time,
      source: reading.value.textContent,
      target: report.value.textContent,
      copy: flight.ink.textContent,
      alpha: +getComputedStyle(flight.element).opacity,
      ratio: Math.hypot(m.a, m.b) / Math.hypot(m.c, m.d),
      startError: distance(point(flight.ink), point(reading.value)),
      endError: distance(point(flight.ink), point(report.value)),
    };
  });
  let invalid = 0;
  const count = svg.children.length;
  try {
    createCellStrip({
      mount: svg,
      x: 0,
      y: 0,
      items: [
        { key: 'same', value: '1' },
        { key: 'same', value: '2' },
      ],
      cell: { width: 40, height: 30, gap: 8, valueY: 20 },
    });
  } catch {
    invalid++;
  }
  try {
    source.cell('missing' as 'temperature');
  } catch {
    invalid++;
  }
  try {
    copyText({ timeline, mount: svg, source: reading.value, target: reading.value });
  } catch {
    invalid++;
  }
  const data = {
    samples,
    arrival,
    invalid,
    atomicInvalid: svg.children.length === count,
    literalTitle: frame.title.textContent,
    titleChildren: frame.title.children.length,
    roles: [
      frame.title.dataset.handoffProse,
      frame.caption.dataset.handoffProse,
      frame.chapter.dataset.continuity,
    ],
    stable: reading.value === readingNode && reading.label === roleNode,
    publicationBeforeOtherAnimationEnds:
      report.value.textContent === '22 °C' && unrelated.progress < 1,
    targetOwnOpacity: getComputedStyle(report.value).opacity,
    targetParentOpacity: getComputedStyle(targetParent).opacity,
  };
  reading.value.style.setProperty('visibility', 'visible', 'important');
  const liftedTimeline = gsap.timeline({ paused: true });
  const lifted = copyText({
    timeline: liftedTimeline,
    mount: svg,
    source: reading.value,
    target: report.value,
    duration: 1,
    reduced,
    hideSourceDuringFlight: true,
  });
  liftedTimeline.time(unit / 2, false);
  const sourceLift = {
    during: getComputedStyle(reading.value).visibility,
    after: '',
    priority: '',
  };
  lifted.destroy();
  liftedTimeline.kill();
  sourceLift.after = getComputedStyle(reading.value).visibility;
  sourceLift.priority = reading.value.style.getPropertyPriority('visibility');
  reading.value.style.removeProperty('visibility');
  flight.destroy();
  source.destroy();
  frame.destroy();
  const cleanup =
    !flight.element.isConnected &&
    !source.element.isConnected &&
    !frame.title.isConnected &&
    target.element.isConnected &&
    timeline.getChildren().length > 0;
  timeline.kill();
  target.destroy();
  host.remove();
  // The documented starter must remain executable, not just illustrative code.
  const exampleHost = document.createElement('div');
  document.body.append(exampleHost);
  const exampleSvg = svgEl('svg', { width: 1280, height: 720 });
  exampleHost.append(exampleSvg);
  const example = createObservationScene(),
    exampleTimeline = gsap.timeline({ paused: true });
  example.build({
    tl: exampleTimeline,
    reduced,
    stage: {
      size: DEFAULT_STAGE_SIZE,
      svg: exampleSvg,
      dom: exampleHost,
      canvas: document.createElement('canvas'),
      cam: ortho2D(),
      reduced,
    },
  });
  const before = exampleSvg.querySelector('[data-cell-key="reported"] text')?.textContent;
  exampleTimeline.time(exampleTimeline.duration(), false);
  const exampleResult = {
    before,
    after: exampleSvg.querySelector('[data-cell-key="reported"] text')?.textContent,
    steps: Object.keys(exampleTimeline.labels).length,
  };
  exampleTimeline.kill();
  example.teardown?.();
  const exampleClean = exampleSvg.children.length === 0 && exampleHost.children.length === 1;
  exampleHost.remove();
  return { ...data, sourceLift, cleanup, exampleResult, exampleClean };
}
