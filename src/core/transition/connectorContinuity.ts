import { gsap } from 'gsap';
import type { ContinuityConnector } from '../continuity.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
type Point = { x: number; y: number; anchor?: string };
export type ConnectorBox = { left: number; top: number; width: number; height: number };
export interface ConnectorSnapshot {
  from: Point;
  to: Point;
  headLength: number;
  headAngle: number;
  stroke: string;
  strokeWidth: number;
  opacity: number;
}

/** Only explicitly authored straight arrows participate. Capture paint before
 * the live scene is hidden; copies must not lose inherited dimming. */
export function captureConnector(element: Element, layer: Element): ConnectorSnapshot | undefined {
  if (!(element instanceof SVGPathElement)) return;
  const raw = element.dataset.continuityConnector;
  if (!raw) return;
  let spec: ContinuityConnector;
  try {
    spec = JSON.parse(raw);
  } catch {
    return;
  }
  const matrix = element.getScreenCTM();
  if (!matrix) return;
  const scale = Math.hypot(matrix.a, matrix.b);
  // A rigid arrowhead requires a uniform, non-sheared source transform.
  if (
    scale <= 0 ||
    Math.abs(scale - Math.hypot(matrix.c, matrix.d)) > 0.001 ||
    Math.abs(matrix.a * matrix.c + matrix.b * matrix.d) > 0.001
  )
    return;
  const point = (p: Point): Point => {
    const q = new DOMPoint(p.x, p.y).matrixTransform(matrix);
    return { x: q.x, y: q.y, anchor: p.anchor };
  };
  const style = getComputedStyle(element);
  let opacity = 1;
  for (let node: Element | null = element; node; node = node.parentElement) {
    opacity *= Number(getComputedStyle(node).opacity);
    if (node === layer) break;
  }
  return {
    from: point(spec.from),
    to: point(spec.to),
    headLength: (spec.headLength ?? 9) * scale,
    headAngle: spec.headAngle ?? 0.5,
    stroke: style.stroke,
    strokeWidth: parseFloat(style.strokeWidth) * scale,
    opacity: opacity * Number(style.strokeOpacity),
  };
}

type AnchorPair = { from: ConnectorBox; to: ConnectorBox; delay: number };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = gsap.parseEase('power2.inOut');
const progress = (time: number, delay: number) =>
  ease(Math.max(0, Math.min(1, (time - delay) / 0.72)));

/** Slide an attachment around the rectangle perimeter rather than cutting
 * diagonally through its interior when the connected side changes. */
function attachment(
  a: Point,
  b: Point,
  t: number,
  time: number,
  anchors: ReadonlyMap<string, AnchorPair>,
): Point {
  const key = b.anchor ?? a.anchor,
    pair = key ? anchors.get(key) : undefined;
  if (!pair) return { x: mix(a.x, b.x, t), y: mix(a.y, b.y, t) };
  const normal = (p: Point, r: ConnectorBox) => ({
    x: (p.x - r.left - r.width / 2) / (r.width / 2),
    y: (p.y - r.top - r.height / 2) / (r.height / 2),
  });
  const u = normal(a, pair.from),
    v = normal(b, pair.to);
  const x = mix(u.x, v.x, t),
    y = mix(u.y, v.y, t),
    radius = Math.max(Math.abs(x), Math.abs(y));
  const boxProgress = progress(time, pair.delay);
  const left = mix(pair.from.left, pair.to.left, boxProgress),
    top = mix(pair.from.top, pair.to.top, boxProgress);
  const width = mix(pair.from.width, pair.to.width, boxProgress),
    height = mix(pair.from.height, pair.to.height, boxProgress);
  if (radius < 1e-8) return { x: left + width / 2, y: top };
  return {
    x: left + width / 2 + ((x / radius) * width) / 2,
    y: top + height / 2 + ((y / radius) * height) / 2,
  };
}

export function playConnectorTransition({
  timeline,
  from,
  to,
  key,
  mount,
  before,
  delay = 0,
  anchors,
}: {
  timeline: gsap.core.Timeline;
  from: ConnectorSnapshot;
  to: ConnectorSnapshot;
  key: string;
  mount: HTMLElement;
  before: Node;
  delay?: number;
  anchors: ReadonlyMap<string, AnchorPair>;
}): SVGPathElement {
  const canvas = document.createElementNS(SVG_NS, 'svg');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;overflow:visible;';
  const path = document.createElementNS(SVG_NS, 'path');
  path.dataset.continuityGeometry = key;
  path.dataset.continuityConnectorGeometry = 'true';
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', from.stroke);
  path.setAttribute('stroke-width', String(from.strokeWidth));
  path.setAttribute('opacity', String(from.opacity));
  canvas.append(path);
  mount.insertBefore(canvas, before);
  const state = { time: 0 };
  const end =
    0.72 +
    Math.max(
      delay,
      ...[from.from, from.to, to.from, to.to].map((p) =>
        p.anchor ? (anchors.get(p.anchor)?.delay ?? 0) : 0,
      ),
    );
  const render = () => {
    const t = progress(state.time, delay),
      a = attachment(from.from, to.from, t, state.time, anchors),
      b = attachment(from.to, to.to, t, state.time, anchors);
    const angle = Math.atan2(b.y - a.y, b.x - a.x),
      headAngle = mix(from.headAngle, to.headAngle, t);
    const length = Math.min(
      mix(from.headLength, to.headLength, t),
      Math.hypot(b.x - a.x, b.y - a.y),
    );
    path.setAttribute(
      'd',
      `M${a.x},${a.y} L${b.x},${b.y} M${b.x - length * Math.cos(angle - headAngle)},${b.y - length * Math.sin(angle - headAngle)} L${b.x},${b.y} L${b.x - length * Math.cos(angle + headAngle)},${b.y - length * Math.sin(angle + headAngle)}`,
    );
    path.dataset.connectorFrom = `${a.x},${a.y}`;
    path.dataset.connectorTo = `${b.x},${b.y}`;
  };
  render();
  // The boxes may have independent delays. Keep following their actual
  // progress even before or after the connector's own change of orientation.
  timeline.to(state, { time: end, duration: end, ease: 'none', onUpdate: render }, 0);
  timeline.to(
    path,
    {
      attr: { stroke: to.stroke, 'stroke-width': to.strokeWidth, opacity: to.opacity },
      duration: 0.72,
      ease: 'power2.inOut',
    },
    delay,
  );
  return path;
}
