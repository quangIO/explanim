import { gsap } from 'gsap';
import type { ContinuityDecision } from '../diagnostics.js';
import type { SceneTransitionSpec } from '../types.js';
import { visualClone, localizeIds } from '../visualSnapshot.js';
import { playConnectorTransition } from './connectorContinuity.js';
import { playMorphTransition } from './pathMorph.js';
import { hideLayers, mountPortal, scenePortal } from './portal.js';
import { matchPaint } from './screenPaint.js';
import { holdSteady } from './steady.js';
import { planZoom, playZoom } from './zoom.js';

const SPEED = 0.9;
const FADE_SPAN = 0.48;
const CARRY_SPAN = 0.72;
const ZOOM_SECONDS = 1.8;

/** Wall-clock durations of the three handoff modes, in seconds. */
export const TRANSITION_DURATION = {
  fade: FADE_SPAN / SPEED,
  carry: CARRY_SPAN / SPEED,
  zoom: ZOOM_SECONDS,
} as const;

/** Extra seconds a camera zoom takes over a carried handoff. Subtract from the preceding `hold`
 * when matching a pre-recorded voiceover. */
export const ZOOM_OVERHEAD = TRANSITION_DURATION.zoom - TRANSITION_DURATION.carry;
import {
  ANCHOR,
  SVG_NS,
  captureScene,
  labelsIn,
  type AnchorSnapshot,
  type Box,
  type LabelSnapshot,
  type SceneSnapshot,
  type Visual,
} from './snapshot.js';

export interface SceneTransition {
  /** Advance a paused handoff on an external frame clock. */
  readonly duration: number;
  sample(progress: number): void;
  /** Settle immediately, including when navigation interrupts the handoff. */
  finish(): void;
  readonly finished: Promise<void>;
  playback(rate: number, paused: boolean): void;
}

function uniformTextScale(from: AnchorSnapshot, to: AnchorSnapshot): number | undefined {
  if (from.textMatrix && to.textMatrix) {
    const [a, b] = from.textMatrix,
      [c, d] = to.textMatrix;
    const scale = Math.hypot(c, d) / Math.hypot(a, b);
    if (
      Number.isFinite(scale) &&
      scale > 0 &&
      from.textMatrix.every((value, i) => Math.abs(value * scale - to.textMatrix![i]) < 0.001)
    )
      return scale;
    return;
  }
  const scale = to.box.width / from.box.width;
  return Math.abs(from.box.height * scale - to.box.height) < 0.5 ? scale : undefined;
}

function uniformGraphicScale(from: AnchorSnapshot, to: AnchorSnapshot): number | undefined {
  const scale = uniformTextScale(from, to);
  // SVG text bounds inside an otherwise unchanged graphic are rounded at
  // the current screen scale (81px may become 41px at half scale).
  return scale !== undefined &&
    Math.abs(from.box.width * scale - to.box.width) <= 1 &&
    Math.abs(from.box.height * scale - to.box.height) <= 1
    ? scale
    : undefined;
}

/** One owner for inherited opacity on retained copies, allowing both dimming
 * and relighting without multiplying a faded ancestor twice. */
function ownOpacity(copy: HTMLDivElement, key: string, opacity: number): void {
  const anchor = copy.querySelector<Visual>(`[data-continuity="${CSS.escape(key)}"]`);
  for (let node: Element | null = anchor; node && node !== copy; node = node.parentElement)
    (node as Visual).style.opacity = '1';
  copy.style.opacity = String(opacity);
}

function sameLabelPlacement(a: LabelSnapshot, b: LabelSnapshot, from: Box, to: Box): boolean {
  return (
    a.signature === b.signature &&
    Math.abs(a.box.width - b.box.width) < 0.5 &&
    Math.abs(a.box.height - b.box.height) < 0.5 &&
    Math.abs(a.box.left - from.left - (b.box.left - to.left)) < 0.5 &&
    Math.abs(a.box.top - from.top - (b.box.top - to.top)) < 0.5
  );
}

/** Both scenes promise the same ink, and an ordinary SVG proves them wrong. */
const brokenRetention = (from: AnchorSnapshot, to: AnchorSnapshot): boolean =>
  from.retain &&
  to.retain &&
  !(from.typesetMath && to.typesetMath) &&
  from.graphicPaint !== undefined &&
  to.graphicPaint !== undefined &&
  from.graphicPaint !== to.graphicPaint;

/**
 * Play after the incoming scene has been synchronously rendered at its step.
 * Temporary copies own every animated transform; diagram geometry is untouched.
 * The caller owns reduced-motion policy and its navigation/transitioning flag.
 */
export function playSceneTransition(
  snapshot: SceneSnapshot,
  svg: SVGSVGElement,
  dom: HTMLElement,
  root: HTMLElement,
  direction = 1,
  report?: (decision: ContinuityDecision) => void,
  spec?: SceneTransitionSpec,
): SceneTransition {
  const kind = typeof spec === 'string' ? spec : (spec?.kind ?? 'auto');
  const customDuration = typeof spec === 'object' ? spec.duration : undefined;
  if (customDuration !== undefined && (!Number.isFinite(customDuration) || customDuration < 0))
    throw new Error('Transition duration must be a nonnegative number');
  if (kind === 'cut' || customDuration === 0) {
    return {
      duration: 0,
      sample() {},
      finish() {},
      finished: Promise.resolve(),
      playback() {},
    };
  }
  const incoming = captureScene(svg, dom, kind === 'auto' && snapshot.anchors.size > 0);
  const portal = scenePortal(root, 'scene-transition');
  const outgoingContext = document.createElement('div');
  const incomingContext = document.createElement('div');
  outgoingContext.dataset.copyContext = 'from';
  incomingContext.dataset.copyContext = 'to';
  for (const context of [outgoingContext, incomingContext])
    context.style.cssText = 'position:absolute;inset:0;';
  for (const layer of snapshot.layers) outgoingContext.append(layer.element);
  for (const layer of incoming.layers) incomingContext.append(layer.element);
  portal.append(outgoingContext, incomingContext);

  const pairs = [...incoming.anchors].flatMap(([key, to]) => {
    const source = snapshot.anchors.get(to.sourceKey ?? key);
    if (!source) {
      report?.({
        key,
        source: to.sourceKey ?? key,
        mode: 'unmatched',
        reason: 'No visible outgoing anchor with this identity',
      });
      return [];
    }
    // A value may be copied into several hypotheses. Each flight needs its own
    // visual tree; reusing one DOM node would silently discard the first copy.
    const element = visualClone(source.element);
    localizeIds(element);
    return [{ key, from: { ...source, element }, to }];
  });
  if (report) {
    const used = new Set(pairs.map((pair) => pair.from.key));
    for (const key of snapshot.anchors.keys())
      if (!used.has(key))
        report({
          key,
          source: key,
          mode: 'unmatched',
          reason: 'No visible incoming anchor uses this identity',
        });
  }
  portal.dataset.connections = pairs.map((pair) => pair.key).join(' ');
  const flight = planZoom(pairs);
  for (const { from, to } of flight?.marks ?? pairs) {
    for (const [context, key] of [
      [outgoingContext, from.key],
      [incomingContext, to.key],
    ] as const) {
      for (const node of context.querySelectorAll<Visual>(ANCHOR)) {
        if (node.dataset.continuity === key) node.style.visibility = 'hidden';
      }
    }
  }
  // Animate copies of the incoming content too. Original inline styles and GSAP
  // caches remain intact, including visibility settings deliberately authored.
  const reveal = hideLayers(svg, dom);
  mountPortal(portal, root);
  let resolve!: () => void;
  const finished = new Promise<void>((done) => {
    resolve = done;
  });
  let settled = false;
  let timeline: gsap.core.Timeline | undefined;
  const finish = (): void => {
    if (settled) return;
    settled = true;
    timeline?.kill();
    portal.remove();
    reveal();
    removeEventListener('resize', finish);
    removeEventListener('fullscreenchange', finish);
    resolve();
  };
  addEventListener('resize', finish, { once: true });
  addEventListener('fullscreenchange', finish, { once: true });
  timeline = gsap.timeline({ onComplete: finish, paused: true });
  const speed = SPEED;
  const play = (): SceneTransition => {
    const raw = timeline!.duration();
    const scale =
      customDuration !== undefined &&
      Number.isFinite(customDuration) &&
      customDuration > 0 &&
      raw > 0
        ? raw / customDuration
        : kind === 'auto'
          ? speed
          : 1;
    timeline!.timeScale(scale).play(0);
    return {
      duration: raw / scale,
      sample(progress) {
        if (!settled) timeline?.pause().progress(progress, false);
      },
      finish,
      finished,
      playback(rate, paused) {
        timeline?.timeScale(rate * scale).paused(paused);
      },
    };
  };
  if (kind !== 'auto') {
    const dir = direction < 0 ? -1 : 1;
    if (kind === 'fade') {
      const dur = TRANSITION_DURATION.fade;
      timeline.to(outgoingContext, { opacity: 0, duration: dur, ease: 'power1.inOut' }, 0);
      timeline.fromTo(
        incomingContext,
        { opacity: 0 },
        { opacity: 1, duration: dur, ease: 'power1.inOut' },
        0,
      );
    } else if (kind === 'fade-black') {
      const half = 0.35;
      portal.style.background = '#000';
      timeline.to(outgoingContext, { opacity: 0, duration: half, ease: 'power1.in' }, 0);
      timeline.fromTo(
        incomingContext,
        { opacity: 0 },
        { opacity: 1, duration: half, ease: 'power1.out' },
        half,
      );
    } else if (kind === 'slide') {
      const dur = 0.55;
      timeline.to(
        outgoingContext,
        { xPercent: -dir * 100, duration: dur, ease: 'power2.inOut' },
        0,
      );
      timeline.fromTo(
        incomingContext,
        { xPercent: dir * 100 },
        { xPercent: 0, duration: dur, ease: 'power2.inOut' },
        0,
      );
    } else if (kind === 'wipe') {
      const dur = 0.55;
      const hidden = dir > 0 ? 'inset(0% 100% 0% 0%)' : 'inset(0% 0% 0% 100%)';
      timeline.fromTo(
        incomingContext,
        { clipPath: hidden },
        { clipPath: 'inset(0% 0% 0% 0%)', duration: dur, ease: 'power2.inOut' },
        0,
      );
    }
    return play();
  }
  if (flight) {
    for (const pair of pairs)
      report?.({
        key: pair.key,
        source: pair.from.key,
        mode: 'zoom',
        reason:
          pair === flight.frame
            ? `The camera moves by a factor of ${flight.aim.scale.toFixed(1)}`
            : !flight.marks.includes(pair)
              ? 'It stays in its drawing'
              : brokenRetention(pair.from, pair.to)
                ? 'Retained SVG paint changed'
                : 'It is followed on its own',
      });
    playZoom({
      ...flight,
      timeline,
      duration: ZOOM_SECONDS * speed,
      stage: svg,
      outgoing: outgoingContext,
      incoming: incomingContext,
      portal,
    });
    return play();
  }
  // From back to front: panels on the move, lines on the move, what holds still behind the two
  // scenes, the scenes, what holds still in front of them, and marks that are followed one by one.
  const { back, front } = holdSteady(outgoingContext, incomingContext);
  const panels = document.createElement('div');
  portal.prepend(panels, back);
  portal.append(front);
  // Unrelated diagrams swap almost in sequence, so they never read as one
  // drawing. The fades meet at about a third opacity: the stage is never blank.
  const swap = pairs.length ? 0.68 : FADE_SPAN;
  const trade = (from: Element, to: Element, fade: number) => {
    timeline!.to(from, { opacity: 0, duration: fade, ease: 'power1.in' }, 0);
    timeline!.fromTo(
      to,
      { opacity: 0 },
      { opacity: 1, duration: fade, ease: 'power1.out' },
      swap - fade,
    );
  };
  trade(outgoingContext, incomingContext, swap * 0.625);
  // Two headings or two captions in one place would be hard to read. One leaves before the next.
  for (const role of ['title', 'caption']) {
    const [from, to] = [outgoingContext, incomingContext].map((context) =>
      context.querySelector(`[data-handoff-prose="${role}"]`),
    );
    if (from && to) trade(from, to, swap / 2);
  }
  const connectorAnchors = new Map(
    pairs.map((pair) => [
      pair.key,
      { from: pair.from.box, to: pair.to.box, delay: Math.max(pair.from.delay, pair.to.delay) },
    ]),
  );
  for (const { key, from, to } of pairs) {
    if (from.connector && to.connector) {
      report?.({
        key,
        source: from.key,
        mode: 'connector',
        reason: 'Endpoints follow their carried anchors',
      });
      playConnectorTransition({
        timeline,
        from: from.connector,
        to: to.connector,
        key,
        mount: portal,
        before: incomingContext,
        delay: Math.max(from.delay, to.delay),
        anchors: connectorAnchors,
      });
      continue;
    }
    if (from.morph && to.morph) {
      report?.({
        key,
        source: from.key,
        mode: 'morph',
        reason: 'Morph resampled SVG path geometry without stretching borders',
      });
      playMorphTransition({
        timeline,
        from: from.morph,
        to: to.morph,
        key,
        mount: portal,
        panels,
        still: back,
        delay: Math.max(from.delay, to.delay),
      });
      continue;
    }
    if (from.rectangle && to.rectangle) {
      report?.({
        key,
        source: from.key,
        mode: 'rectangle',
        reason: 'Interpolate rectangle geometry without stretching borders',
      });
      const canvas = document.createElementNS(SVG_NS, 'svg');
      canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;overflow:visible;';
      const rect = document.createElementNS(SVG_NS, 'rect');
      rect.dataset.continuityGeometry = key;
      const geometry = (anchor: AnchorSnapshot) => ({
        x: anchor.box.left,
        y: anchor.box.top,
        width: anchor.box.width,
        height: anchor.box.height,
        ...anchor.rectangle,
      });
      const [start, end] = matchPaint(geometry(from), geometry(to));
      for (const [name, value] of Object.entries(start)) rect.setAttribute(name, String(value));
      // Filled panels sit below everything in both scenes. Open frames sit above their carried
      // contents, otherwise a resizing opaque surface can cover an edge.
      canvas.append(rect);
      if (from.rectangle.fill === 'none' && to.rectangle.fill === 'none') portal.append(canvas);
      else panels.append(canvas);
      timeline.to(
        rect,
        { attr: end, duration: CARRY_SPAN, ease: 'power2.inOut' },
        Math.max(from.delay, to.delay),
      );
      continue;
    }
    const a = from.element,
      b = to.element;
    const delay = Math.max(from.delay, to.delay);
    a.dataset.continuityCopy = b.dataset.continuityCopy = key;
    a.dataset.copyRole = 'from';
    b.dataset.copyRole = 'to';
    a.style.willChange = b.style.willChange = 'transform';
    b.style.opacity = '0';
    portal.append(a, b);
    // Different MathJax formulas still contain type. Crossfade their natural
    // glyph geometry at a shared center; never stretch a numerator or glyph
    // merely because the destination equation has another aspect ratio.
    const text = from.textOnly || to.textOnly || (from.typesetMath && to.typesetMath);
    const sx = from.box.width > 0.5 && to.box.width > 0.5 ? to.box.width / from.box.width : 1;
    const sy = from.box.height > 0.5 && to.box.height > 0.5 ? to.box.height / from.box.height : 1;
    // An unchanged label is the audience's tracking point. Carry one copy
    // without stretching or dissolving it, then exchange identical end frames.
    // Retained paint may move and scale uniformly. A size change must not
    // silently opt an unchanged raster back into a two-copy crossfade.
    const identicalSvg = from.graphicPaint !== undefined && from.graphicPaint === to.graphicPaint;
    // An assertion can bridge representations we cannot inspect (canvas, or
    // differently sized MathJax output). It cannot override a proven change
    // inside an ordinary SVG; that would swap different end frames abruptly.
    const contradictedRetention = brokenRetention(from, to);
    const assertedGraphic =
      from.retain && to.retain && from.text === to.text && !contradictedRetention;
    if (contradictedRetention)
      a.dataset.continuityRejected = b.dataset.continuityRejected = 'changed-svg-paint';
    const graphicScale =
      identicalSvg || assertedGraphic ? uniformGraphicScale(from, to) : undefined;
    const retainedGraphic = graphicScale !== undefined;
    if (retainedGraphic) {
      a.dataset.continuityPaint = b.dataset.continuityPaint = identicalSvg
        ? 'identical'
        : 'asserted';
    }
    const labelScale = uniformTextScale(from, to);
    const sameLabel =
      from.textOnly &&
      to.textOnly &&
      from.text === to.text &&
      from.textPaint === to.textPaint &&
      labelScale !== undefined;
    const heldInk = sameLabel || retainedGraphic;
    report?.({
      key,
      source: from.key,
      mode: sameLabel ? 'retained-text' : retainedGraphic ? 'retained-graphic' : 'crossfade',
      reason: sameLabel
        ? 'Same text, paint, and uniform scale'
        : retainedGraphic
          ? identicalSvg
            ? 'Identical SVG paint'
            : 'Author asserted retained paint'
          : from.textOnly && to.textOnly
            ? from.text !== to.text
              ? 'Text changed'
              : from.textPaint !== to.textPaint
                ? 'Text paint changed'
                : 'Text transform is not a uniform scale'
            : contradictedRetention
              ? 'Retained SVG paint changed'
              : identicalSvg || assertedGraphic
                ? 'Graphic transform is not a uniform scale'
                : 'Graphic paint changed or cannot be retained safely',
    });
    if (heldInk)
      a.dataset.continuityMinimum = b.dataset.continuityMinimum = String(
        Math.min(from.opacity, to.opacity),
      );
    const dx =
      to.box.left - from.box.left + (text && !sameLabel ? (to.box.width - from.box.width) / 2 : 0);
    const dy =
      to.box.top - from.box.top + (text && !sameLabel ? (to.box.height - from.box.height) / 2 : 0);
    if (heldInk) {
      ownOpacity(a, from.key, from.opacity);
      ownOpacity(b, to.key, to.opacity);
      b.style.opacity = '0';
    }
    timeline.to(
      a,
      {
        x: dx,
        y: dy,
        scaleX: sameLabel ? labelScale : retainedGraphic ? graphicScale : text ? 1 : sx,
        scaleY: sameLabel ? labelScale : retainedGraphic ? graphicScale : text ? 1 : sy,
        duration: 0.72,
        ease: 'power2.inOut',
      },
      delay,
    );
    timeline.fromTo(
      b,
      {
        x: -dx,
        y: -dy,
        scaleX: retainedGraphic ? 1 / graphicScale! : text ? 1 : 1 / sx,
        scaleY: retainedGraphic ? 1 / graphicScale! : text ? 1 : 1 / sy,
        opacity: 0,
      },
      { x: 0, y: 0, scaleX: 1, scaleY: 1, duration: 0.72, ease: 'power2.inOut' },
      delay,
    );
    // Identical labels remain fully readable throughout the carry.
    if (sameLabel || retainedGraphic) {
      timeline.to(a, { opacity: to.opacity, duration: 0.72, ease: 'power2.inOut' }, delay);
      timeline.set(a, { opacity: 0 }, delay + 0.72);
      timeline.set(b, { opacity: to.opacity }, delay + 0.72);
    } else {
      // These are explicitly the same object in different representations.
      // Change its paint near landing; never wipe across text or borders.
      timeline.to(a, { opacity: 0, duration: 0.24, ease: 'power1.inOut' }, delay + 0.48);
      timeline.to(b, { opacity: 1, duration: 0.24, ease: 'power1.inOut' }, delay + 0.48);
    }
    if (!text && !retainedGraphic) {
      // Respect authored visibility. A temporary copy must never reveal a
      // parked/hidden label or brighten intentionally dimmed context.
      const anchorA = a.querySelector(`[data-continuity="${CSS.escape(from.key)}"]`)!;
      const anchorB = b.querySelector(`[data-continuity="${CSS.escape(to.key)}"]`)!;
      const labelsA = labelsIn(anchorA),
        labelsB = labelsIn(anchorB);
      const preservedA = new Set<Element>(),
        preservedB = new Set<Element>();
      for (const source of from.labels) {
        const matches = to.labels.filter((destination) =>
          sameLabelPlacement(source, destination, from.box, to.box),
        );
        if (matches.length !== 1) continue;
        const destination = matches[0];
        if (
          from.labels.filter((other) => sameLabelPlacement(other, destination, from.box, to.box))
            .length !== 1
        )
          continue;
        const sourceNode = labelsA[source.index],
          destinationNode = labelsB[destination.index];
        if (!sourceNode || !destinationNode) continue;
        preservedA.add(sourceNode);
        preservedB.add(destinationNode);
        (sourceNode as SVGElement).style.visibility = 'hidden';
        (destinationNode as SVGElement).style.visibility = 'hidden';
        const ink = visualClone(source.element);
        localizeIds(ink);
        ink.dataset.continuityInk = key;
        portal.append(ink);
        // This copy keeps its original ancestor opacity and glyph dimensions.
        // The changing parent geometry has a separate animation owner.
        timeline.to(
          ink,
          {
            x: destination.box.left - source.box.left,
            y: destination.box.top - source.box.top,
            duration: 0.72,
            ease: 'power2.inOut',
          },
          delay,
        );
      }
      for (const label of labelsA) {
        if (!preservedA.has(label) && Number(getComputedStyle(label).opacity) > 0)
          timeline.to(label, { opacity: 0, duration: 0.18 }, delay);
      }
      for (const label of labelsB) {
        const style = getComputedStyle(label),
          opacity = Number(style.opacity);
        if (!preservedB.has(label) && opacity > 0 && style.visibility !== 'hidden')
          timeline.fromTo(label, { opacity: 0 }, { opacity, duration: 0.24 }, delay + 0.48);
      }
    }
  }
  return play();
}
