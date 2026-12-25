/// <reference types="gsap" preserve="true" />
// Semantic SVG math animation, independent of any slide or storyboard.
import { svgEl } from '../core/dom.js';

export interface MathMotionView {
  element: HTMLElement;
  context?: boolean;
  labels?: HTMLElement[];
}
export interface MathMotionOptions {
  mount: HTMLElement;
  timeline: gsap.core.Timeline;
  views: MathMotionView[];
  width: number;
  height: number;
  reduced?: boolean;
}
export function mathFrame(build: (term: (key: string, tex: string) => string) => string) {
  const terms = new Map<string, string>();
  const tex = build((key, value) => {
    if (!/^[a-zA-Z0-9_-]+$/.test(key)) throw new Error(`Invalid math term key: ${key}`);
    terms.set(key, value);
    return String.raw`\data{math-key=${key}}{${value}}`;
  });
  return { tex, terms };
}
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Glyph {
  el: SVGGraphicsElement;
  box: Box;
  key: string;
  ink: string;
  kind: 'glyph' | 'rule' | 'cancel';
  role: 'main' | 'reference' | 'detail';
  index: number;
  matrix: DOMMatrix;
  paint: { fill: string; stroke: string; width: string };
  alpha: number;
  viewportClips: string[];
}
let clipSerial = 0;

/** MathJax stretches delimiter pieces beyond a nested SVG's viewport. The
 * original paint is clipped there, although getBoundingClientRect includes
 * the whole path. Preserve those clips when lifting a path into a morph. */
function viewportClips(el: SVGGraphicsElement, matrix: DOMMatrix): string[] {
  const clips: string[] = [];
  const inverse = matrix.inverse();
  for (let node = el.parentElement; node instanceof SVGElement; node = node.parentElement) {
    if (!(node instanceof SVGSVGElement) || getComputedStyle(node).overflow === 'visible') continue;
    const screen = node.getScreenCTM();
    const width = node.width.baseVal.value;
    const height = node.height.baseVal.value;
    if (!screen || !(width > 0 && height > 0)) continue;
    const vb = node.viewBox.baseVal;
    let x = 0,
      y = 0,
      w = width,
      h = height;
    if (vb.width > 0 && vb.height > 0) {
      ({ x, y, width: w, height: h } = vb);
      const aspect = node.preserveAspectRatio.baseVal;
      if (aspect.align > 1) {
        const fit =
          aspect.meetOrSlice === 2
            ? Math.max(width / w, height / h)
            : Math.min(width / w, height / h);
        const alignment = aspect.align - 2;
        x -= ((width / fit - w) * (alignment % 3)) / 2;
        y -= ((height / fit - h) * Math.floor(alignment / 3)) / 2;
        w = width / fit;
        h = height / fit;
      }
    }
    const local = inverse.multiply(screen);
    const corners = [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ];
    clips.push(
      corners
        .map(([x, y]) => {
          const p = new DOMPoint(x, y).matrixTransform(local);
          return `${p.x},${p.y}`;
        })
        .join(' '),
    );
  }
  return clips;
}
export interface MorphOptions {
  // A newly introduced denominator visibly branches from the existing one.
  copies?: Record<string, string>;
  // Independent statements enter in place, never glyph-matched.
  statement?: boolean;
  retainMain?: boolean;
  // Marked cancellations contract before the remaining terms close the gap.
  cancel?: string[][];
  arcs?: Record<string, number>;
  // Absolute ink-top lane in the motion canvas. Copies leave their premise
  // vertically, travel along this clear row, then enter the substitution slot.
  copyLane?: number;
}

/** Mount all frame elements before measuring. Caller owns layout and timeline.
 * Mark reference/detail containers with data-math-role; unmarked ink is main.
 * Give equal semantic keys only to terms that are actually carried/substituted.
 */
export function createMathMotion({
  mount,
  timeline,
  views,
  width,
  height,
  reduced = false,
}: MathMotionOptions) {
  if (!(width > 0 && height > 0)) throw new Error('Math motion needs a positive viewBox');
  const hosts = views.map((view) => view.element);
  const layers: SVGSVGElement[] = [];
  const surface = mount.getBoundingClientRect(),
    scale = surface.width / width;
  if (!(scale > 0))
    throw new Error('Mount math frames in a visible, sized canvas before measuring');
  const rect = (el: Element): Box => {
    const r = el.getBoundingClientRect();
    return {
      x: (r.left - surface.left) / scale,
      y: (r.top - surface.top) / scale,
      w: r.width / scale,
      h: r.height / scale,
    };
  };
  const glyphs: Glyph[][] = hosts.map((host) =>
    [...host.querySelectorAll<SVGGraphicsElement>('path, rect, line, polyline')]
      .flatMap((el) => {
        if (el.closest('defs') || el.hasAttribute('data-hitbox')) return [];
        const matrix = el.getScreenCTM();
        if (!matrix) return [];
        const box = rect(el),
          style = getComputedStyle(el);
        const kind = el.hasAttribute('data-c')
          ? 'glyph'
          : el.closest('[data-mml-node="menclose"]')
            ? 'cancel'
            : 'rule';
        const owner =
          el.closest('[data-math-key]') ||
          (kind === 'cancel'
            ? el.closest('[data-mml-node="menclose"]')?.querySelector('[data-math-key]')
            : null);
        const key =
          kind === 'rule'
            ? 'rule:' +
              (el
                .closest('[data-mml-node="mfrac"]')
                ?.querySelector('[data-math-key]')
                ?.getAttribute('data-math-key') || '')
            : owner?.getAttribute('data-math-key') || '';
        return [
          {
            el,
            box,
            kind,
            key,
            ink: el.getAttribute('data-c') || kind,
            role: el.closest('[data-math-role=reference]')
              ? 'reference'
              : el.closest('[data-math-role=detail]')
                ? 'detail'
                : 'main',
            matrix: new DOMMatrix([
              matrix.a / scale,
              matrix.b / scale,
              matrix.c / scale,
              matrix.d / scale,
              (matrix.e - surface.left) / scale,
              (matrix.f - surface.top) / scale,
            ]),
            paint: { fill: style.fill, stroke: style.stroke, width: style.strokeWidth },
            alpha: Number(style.opacity),
            viewportClips: viewportClips(el, matrix),
          } as Glyph,
        ];
      })
      .map((glyph, index) => {
        glyph.index = index;
        return glyph;
      }),
  );

  const move = (from: number, to: number, seconds = 1.15, options: MorphOptions = {}) => {
    if (!hosts[from] || !hosts[to] || from === to)
      throw new Error('Math motion needs two distinct valid frames');
    if (
      options.retainMain &&
      (!options.statement || !glyphs[to].some((glyph) => glyph.role === 'reference'))
    )
      throw new Error('Retaining a math premise requires a new statement with a reference row');
    if (!(seconds > 0)) throw new Error('Math motion duration must be positive');
    if (options.copyLane !== undefined && !Number.isFinite(options.copyLane))
      throw new Error('Math copy lane must be finite');
    const start = timeline.duration(),
      duration = reduced ? 0.001 : seconds;
    const layer = svgEl('svg', { viewBox: `0 0 ${width} ${height}`, class: 'math-morph' });
    layer.setAttribute('aria-hidden', 'true');
    layer.dataset.from = String(from);
    layer.dataset.to = String(to);
    Object.assign(layer.style, {
      position: 'absolute',
      inset: '0',
      width: '100%',
      height: '100%',
      overflow: 'visible',
      pointerEvents: 'none',
      visibility: 'hidden',
    });
    mount.appendChild(layer);
    layers.push(layer);
    const definitions = svgEl('defs');
    layer.appendChild(definitions);
    const incoming = svgEl('g'),
      outgoing = svgEl('g');
    // A delayed reveal must be hidden before the overlay can become visible.
    // Delayed fromTo(..., immediateRender:false) leaves the group opaque until
    // its start, producing a visible -> hidden -> visible flash.
    if (options.statement) incoming.style.opacity = '0';
    // Separate facts enter in their own place. Never scroll one theorem into
    // another; only real algebraic identities participate in a glyph carry.
    for (const row of [incoming, outgoing]) {
      layer.appendChild(row);
    }
    const permitted = (a: Glyph, b: Glyph) => {
      // The lower justification is a new fact; it is not an equivalent form of
      // the previous justification. Its terms can leave only for substitution.
      if (b.role === 'detail') return false;
      return (
        !options.statement ||
        (b.role === 'reference' && a.role === (options.retainMain ? 'main' : 'reference'))
      );
    };
    const used = new Set<Glyph>();
    const target = glyphs[to];
    const source = glyphs[from];
    const pairs: { a?: Glyph; b?: Glyph; copy?: boolean }[] = [];
    // Reserve semantic identities first so a stray '+' cannot steal a keyed glyph.
    for (const b of target) {
      const a = source.find(
        (a) =>
          !used.has(a) &&
          permitted(a, b) &&
          a.key === b.key &&
          a.ink === b.ink &&
          a.kind === b.kind,
      );
      if (a) {
        used.add(a);
        pairs.push({ a, b });
      } else pairs.push({ b });
    }
    const copied = new Map<string, Set<Glyph>>();
    for (const pair of pairs.filter((p) => !p.a)) {
      const b = pair.b!;
      const copyKey = options.copies?.[b.key];
      if (copyKey) {
        const consumed = copied.get(b.key) || new Set<Glyph>();
        copied.set(b.key, consumed);
        pair.a = source.find(
          (a) => !consumed.has(a) && a.key === copyKey && a.ink === b.ink && a.kind === b.kind,
        );
        pair.copy = !!pair.a;
        if (pair.a) consumed.add(pair.a);
      }
      if (!pair.a) {
        const a = source
          .filter(
            (a) =>
              !used.has(a) &&
              permitted(a, b) &&
              a.ink === b.ink &&
              a.kind === b.kind &&
              (!a.key || !b.key || (a.kind === 'rule' && b.kind === 'rule')),
          )
          .sort(
            (a, c) =>
              Math.hypot(a.box.x - b.box.x, a.box.y - b.box.y) -
              Math.hypot(c.box.x - b.box.x, c.box.y - b.box.y),
          )[0];
        if (a) {
          pair.a = a;
          used.add(a);
        }
      }
    }
    source.filter((a) => !used.has(a)).forEach((a) => pairs.push({ a }));
    const copyTops = new Map<string, number>();
    for (const { a, b, copy } of pairs)
      if (copy && a && b) copyTops.set(b.key, Math.min(copyTops.get(b.key) ?? Infinity, a.box.y));
    // Copy the actual font path. Its complete SVG transform is normalized to
    // the ink's top-left once; playback only translates and scales that group.
    const sprites = pairs.map((pair) => {
      const g = pair.a || pair.b!,
        ghost = svgEl('g');
      ghost.dataset.movingTerm = pair.b?.key || g.key || g.ink;
      ghost.dataset.glyphKind = g.kind;
      ghost.dataset.ink = g.ink;
      if (pair.a) ghost.dataset.sourceGlyph = String(pair.a.index);
      if (pair.b) ghost.dataset.targetGlyph = String(pair.b.index);
      ghost.dataset.motion = pair.copy
        ? 'copy'
        : pair.a && pair.b
          ? 'carry'
          : pair.a
            ? 'cancel'
            : 'write';
      const m = g.matrix;
      const ink = svgEl('g', {
        transform: `matrix(${m.a} ${m.b} ${m.c} ${m.d} ${m.e - g.box.x} ${m.f - g.box.y})`,
      });
      const shape = g.el.cloneNode(true) as SVGElement;
      shape.removeAttribute('transform');
      shape.removeAttribute('style');
      shape.removeAttribute('id');
      shape.setAttribute('fill', g.paint.fill);
      shape.setAttribute('stroke', g.paint.stroke);
      shape.setAttribute('stroke-width', g.paint.width);
      let previousClip: string | undefined;
      for (const points of g.viewportClips) {
        const id = `math-viewport-${++clipSerial}`;
        const clip = svgEl('clipPath', { id, clipPathUnits: 'userSpaceOnUse' });
        const polygon = svgEl('polygon', { points });
        if (previousClip) polygon.setAttribute('clip-path', `url(#${previousClip})`);
        clip.appendChild(polygon);
        definitions.appendChild(clip);
        previousClip = id;
      }
      if (previousClip) shape.setAttribute('clip-path', `url(#${previousClip})`);
      ink.appendChild(shape);
      ghost.appendChild(ink);
      const row =
        options.statement && !pair.a && pair.b?.role === 'main'
          ? incoming
          : options.statement && !pair.b && pair.a?.role === 'main'
            ? outgoing
            : layer;
      row.appendChild(ghost);
      return { ...pair, ghost, shape };
    });
    timeline.set(layer, { visibility: 'visible' }, start);
    timeline.set(hosts[from], { opacity: 0 }, start);
    for (const label of views[from].labels || []) {
      const copy = label.cloneNode(true) as HTMLElement;
      Object.assign(copy.style, { position: 'static' });
      const box = rect(label);
      const holder = svgEl('foreignObject', { x: box.x, y: box.y, width: box.w, height: box.h });
      holder.appendChild(copy);
      layer.appendChild(holder);
      if (!views[to].context) timeline.to(holder, { opacity: 0, duration: duration * 0.4 }, start);
    }
    if (options.statement) {
      timeline.to(outgoing, { opacity: 0, duration: duration * 0.45, ease: 'power1.inOut' }, start);
      timeline.set(incoming, { opacity: 0 }, start);
      timeline.to(
        incoming,
        { opacity: 1, duration: duration * 0.55, ease: 'power1.inOut' },
        start + duration * 0.25,
      );
    }
    for (const { a, b, ghost, shape, copy } of sprites) {
      const at = a?.box || b!.box,
        end = b?.box || at;
      const glyph = a || b!;
      const transform = (value: Glyph, position: Box) => {
        const ratio =
          Math.hypot(value.matrix.a, value.matrix.b) / Math.hypot(glyph.matrix.a, glyph.matrix.b);
        return {
          x: position.x,
          y: position.y,
          scaleX: glyph.kind === 'glyph' ? ratio : position.w / (glyph.box.w || 1),
          scaleY: glyph.kind === 'glyph' ? ratio : position.h / (glyph.box.h || 1),
          opacity: value.alpha,
          strokeWidth: parseFloat(value.paint.width),
        };
      };
      const initial = transform(a || b!, at),
        final = transform(b || a!, end);
      // SVG CSSPlugin origin compensation moves the origin as a group scales,
      // adding an unintended translation at font-size handoffs. Own the affine
      // matrix explicitly: the ink top-left always lands at (x, y).
      const pose = { ...initial };
      const changesWeight = initial.strokeWidth !== final.strokeWidth;
      const paint = () => {
        ghost.setAttribute(
          'transform',
          `matrix(${pose.scaleX} 0 0 ${pose.scaleY} ${pose.x} ${pose.y})`,
        );
        ghost.style.opacity = String(pose.opacity);
        if (changesWeight) shape.setAttribute('stroke-width', String(pose.strokeWidth));
      };
      const set = (vars: object, time: number) =>
        timeline.set(pose, { ...vars, onUpdate: paint }, time);
      const tween = (vars: object, time: number) =>
        timeline.to(pose, { ...vars, onUpdate: paint }, time);
      paint();
      if (options.statement && ((!a && b?.role === 'main') || (!b && a?.role === 'main'))) {
        set(b ? final : initial, start);
      } else if (a && b) {
        const delay = options.cancel ? duration * 0.38 : 0;
        const travel = duration - delay;
        set(initial, start);
        const arc = options.arcs?.[b.key];
        if (copy && options.copyLane !== undefined) {
          const y = options.copyLane + a.box.y - copyTops.get(b.key)!;
          tween({ y, duration: travel * 0.25, ease: 'power1.inOut' }, start + delay);
          tween(
            {
              x: final.x,
              scaleX: final.scaleX,
              scaleY: final.scaleY,
              duration: travel * 0.45,
              ease: 'power1.inOut',
            },
            start + delay + travel * 0.25,
          );
          tween(
            { ...final, duration: travel * 0.3, ease: 'power1.inOut' },
            start + delay + travel * 0.7,
          );
        } else if (arc) {
          tween(
            {
              x: final.x,
              scaleX: final.scaleX,
              scaleY: final.scaleY,
              opacity: final.opacity,
              strokeWidth: final.strokeWidth,
              duration: travel,
              ease: 'power2.inOut',
            },
            start + delay,
          );
          tween(
            { y: (initial.y + final.y) / 2 + arc, duration: travel * 0.5, ease: 'power1.out' },
            start + delay,
          );
          tween(
            { y: final.y, duration: travel * 0.5, ease: 'power1.in' },
            start + delay + travel * 0.5,
          );
        } else tween({ ...final, duration: travel, ease: 'power2.inOut' }, start + delay);
      } else if (
        (a?.role === 'detail' && !b) ||
        (b?.role === 'detail' && !a) ||
        (a?.role === 'main' && views[from].context && !b)
      ) {
        // Ancillary explanations retire quietly. The two governing equations
        // remain legible; there is no equation carousel or flying text.
        set(b ? { ...final, opacity: 0 } : initial, start);
        tween(
          { opacity: b ? final.opacity : 0, duration: duration * 0.45, ease: 'power1.inOut' },
          start + (b ? duration * 0.3 : 0),
        );
      } else if (b) {
        // New notation has no source to move from. Reveal it at its final size:
        // growing thin absolute-value bars from zero makes them shimmer across
        // subpixels and briefly squeezes the new operators. Carried/copied terms
        // still move; only genuinely new ink enters with a quiet opacity ramp.
        set({ ...final, opacity: 0 }, start);
        tween(
          { opacity: final.opacity, duration: duration * 0.4, ease: 'power1.inOut' },
          start + duration * 0.6,
        );
      } else {
        // Remove crossed-out ink in place. Moving it through retained symbols
        // would briefly turn a valid equation into an illegible collision.
        set(initial, start);
        tween(
          {
            x: at.x + at.w / 2,
            y: at.y + at.h / 2,
            scaleX: 0,
            scaleY: 0,
            duration: duration * 0.35,
            ease: 'power2.inOut',
          },
          start,
        );
      }
    }
    timeline.set(hosts[to], { opacity: 1 }, start + duration);
    timeline.set(layer, { visibility: 'hidden' }, start + duration);
  };
  return { move, destroy: () => layers.forEach((layer) => layer.remove()) };
}
