import { gsap } from 'gsap';
import { svgEl } from '../core/dom.js';
import { refreshTextBox, textBoxPosition } from '../core/textBox.js';
import type { Pt } from '../core/geom.js';

export interface TextCopyOptions {
  timeline: gsap.core.Timeline;
  mount: SVGGraphicsElement;
  source: SVGTextElement;
  target: SVGTextElement;
  duration?: number;
  at?: gsap.Position;
  reduced?: boolean;
  ease?: string;
  /** Optional empty horizontal travel lane, in mount-local coordinates. */
  viaY?: number;
  /** Defaults to the source ink. Applied to the copy and published value. */
  fill?: string;
  /** Lift the source ink for the flight, then restore it at publication. */
  hideSourceDuringFlight?: boolean;
  onLand?: (value: string) => void;
}

/** Copy a plain SVG label into a result slot without cloning its panel.
 * Measures nested transforms and reads the value at departure, not authoring
 * time. Publication is atomic; neither endpoint nor its parent is replaced.
 * Forward/rebuild replay follows the same contract as createBeats callbacks.
 * Rich equations belong to the semantic MathJax motion API.
 */
export function copyText({
  timeline,
  mount,
  source,
  target,
  duration = 0.8,
  at,
  reduced = false,
  ease = 'power2.inOut',
  viaY,
  fill,
  hideSourceDuringFlight = false,
  onLand,
}: TextCopyOptions) {
  if (source === target) throw new Error('A text copy needs distinct source and target labels');
  if (!Number.isFinite(duration) || duration <= 0 || (viaY !== undefined && !Number.isFinite(viaY)))
    throw new Error('Invalid text-copy timing or lane');
  const element = svgEl('g', { 'data-text-copy': 'true', opacity: 0, 'aria-hidden': 'true' });
  const ink = svgEl('text', { x: 0, y: 0 });
  element.append(ink);
  mount.append(element);
  const state = { progress: 0 },
    easeLocal = gsap.parseEase(ease),
    tweens: gsap.core.Animation[] = [];
  let active = false,
    destroyed = false,
    value = '',
    color = '',
    start!: DOMMatrix,
    end!: DOMMatrix,
    startOpacity = 1,
    endOpacity = 1;
  let points: { x: number; y: number }[] = [];
  let sourceVisibility: { value: string; priority: string } | undefined;
  const restoreSource = () => {
    if (!sourceVisibility) return;
    if (sourceVisibility.value)
      source.style.setProperty('visibility', sourceVisibility.value, sourceVisibility.priority);
    else source.style.removeProperty('visibility');
    sourceVisibility = undefined;
  };
  const opacity = (node: Element | null) => {
    let result = 1;
    for (let n = node; n; n = n.parentElement) result *= Number(getComputedStyle(n).opacity);
    return result;
  };
  const position = (label: SVGTextElement, root: DOMMatrix, incoming?: Pt) => {
    const matrix = label.getScreenCTM();
    if (
      !matrix ||
      label.x.baseVal.numberOfItems !== 1 ||
      label.y.baseVal.numberOfItems !== 1 ||
      label.children.length
    )
      throw new Error('Text copies require mounted, single-line SVG text with one x/y position');
    if (
      label.hasAttribute('dx') ||
      label.hasAttribute('dy') ||
      label.hasAttribute('rotate') ||
      label.hasAttribute('textLength')
    )
      throw new Error('Use semantic math motion for positioned glyph runs');
    return root
      .inverse()
      .multiply(matrix)
      .translate(
        incoming?.x ?? label.x.baseVal.getItem(0).value,
        incoming?.y ?? label.y.baseVal.getItem(0).value,
      );
  };
  const render = () => {
    if (!active) return;
    const p = state.progress,
      n = points.length - 1,
      index = Math.min(n - 1, Math.floor(p * n)),
      t = easeLocal(Math.min(1, p * n - index));
    const a = points[index],
      b = points[index + 1],
      scaleProgress = easeLocal(p);
    const mix = (a: number, b: number) => a + (b - a) * scaleProgress;
    element.setAttribute(
      'transform',
      `matrix(${mix(start.a, end.a)} ${mix(start.b, end.b)} ${mix(start.c, end.c)} ${mix(start.d, end.d)} ${a.x + (b.x - a.x) * t} ${a.y + (b.y - a.y) * t})`,
    );
    element.style.opacity = String(startOpacity + (endOpacity - startOpacity) * scaleProgress);
  };
  const departure = () => {
    if (destroyed) throw new Error('Text copy has been destroyed');
    if (!source.isConnected || !target.isConnected || !mount.isConnected)
      throw new Error('Text-copy endpoints must be mounted');
    const root = mount.getScreenCTM();
    if (!root) throw new Error('Text-copy mount needs an SVG coordinate system');
    refreshTextBox(source);
    value = source.textContent ?? '';
    const a = getComputedStyle(source),
      b = getComputedStyle(target);
    if (hideSourceDuringFlight && a.visibility !== 'visible')
      throw new Error('A lifted text-copy source must be visible');
    for (const key of [
      'fontFamily',
      'fontWeight',
      'fontStyle',
      'fontStretch',
      'fontVariant',
      'letterSpacing',
      'wordSpacing',
      'textAnchor',
      'dominantBaseline',
    ] as const)
      if (a[key] !== b[key])
        throw new Error(
          `Text-copy ${key} differs; use compatible label styles or semantic math motion`,
        );
    start = position(source, root);
    end = position(target, root, textBoxPosition(target, value)).scale(
      parseFloat(b.fontSize) / parseFloat(a.fontSize),
    );
    const ratio = Math.hypot(end.a, end.b) / Math.hypot(start.a, start.b);
    if (
      !Number.isFinite(ratio) ||
      ratio <= 0 ||
      (['a', 'b', 'c', 'd'] as const).some((k) => Math.abs(start[k] * ratio - end[k]) > 0.001)
    )
      throw new Error('Text-copy transforms must differ only by translation and uniform scale');
    const sourceOpacity = opacity(source),
      parentOpacity = opacity(target.parentElement),
      mountOpacity = opacity(mount);
    if (mountOpacity <= 0 || Math.max(sourceOpacity, parentOpacity) > mountOpacity + 0.001)
      throw new Error('Use a visible common overlay for text copies');
    startOpacity = sourceOpacity / mountOpacity;
    endOpacity = parentOpacity / mountOpacity;
    color = fill ?? a.fill;
    ink.textContent = value;
    for (const key of [
      'fontFamily',
      'fontSize',
      'fontWeight',
      'fontStyle',
      'fontStretch',
      'fontVariant',
      'fontFeatureSettings',
      'fontKerning',
      'letterSpacing',
      'wordSpacing',
      'textAnchor',
      'dominantBaseline',
      'textRendering',
    ] as const)
      ink.style[key] = a[key];
    ink.style.fill = color;
    points = [
      { x: start.e, y: start.f },
      ...(viaY === undefined
        ? []
        : [
            { x: start.e, y: viaY },
            { x: end.e, y: viaY },
          ]),
      { x: end.e, y: end.f },
    ];
    // Zero-length legs add an accidental pause; retain only real travel.
    points = points.filter(
      (p, i) => !i || Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y) > 0.001,
    );
    if (points.length === 1) points.push({ ...points[0] });
    if (hideSourceDuringFlight) {
      sourceVisibility = {
        value: source.style.getPropertyValue('visibility'),
        priority: source.style.getPropertyPriority('visibility'),
      };
      source.style.visibility = 'hidden';
    }
    target.style.opacity = '0';
    state.progress = 0;
    active = true;
    render();
  };
  const begin = at ?? timeline.duration();
  // GSAP represents .call() as a zero-duration Tween. Its broader .recent()
  // type also includes bare functions added with .add(), which we never use.
  const recent = () => timeline.recent() as gsap.core.Animation;
  timeline.call(departure, [], begin);
  tweens.push(recent());
  // '<' binds to the departure callback even when the caller supplies a label.
  timeline.fromTo(
    state,
    { progress: 0 },
    {
      progress: 1,
      duration: reduced ? 0.001 : duration,
      ease: 'none',
      immediateRender: false,
      onUpdate: render,
    },
    '<',
  );
  const arrival = recent().endTime();
  tweens.push(recent());
  timeline.call(
    () => {
      target.textContent = value;
      refreshTextBox(target);
      target.style.fill = color;
      target.style.opacity = '1';
      element.style.opacity = '0';
      restoreSource();
      active = false;
      onLand?.(value);
    },
    [],
    arrival,
  );
  tweens.push(recent());
  return {
    element,
    ink,
    destroy() {
      for (const tween of tweens) tween.kill();
      restoreSource();
      element.remove();
      destroyed = true;
      active = false;
    },
  };
}
