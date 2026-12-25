import { gsap } from 'gsap';
import { createTrack, type MoveOptions } from './track.js';

export interface PathMilestone {
  x: number;
  y: number;
  after?: number;
}
export interface PathFrame {
  distance: number;
  progress: number;
  x: number;
  y: number;
  angle: number;
  passed: readonly boolean[];
  reached: number;
  finished: boolean;
}
export interface PathMotionOptions {
  path: SVGPathElement;
  /** A wrapper group owned by this motion; put artwork/transforms inside it. */
  actor: SVGGElement;
  /** Sprite artwork can stay upright and mirror on leftward travel. */
  orientation?: 'tangent' | 'horizontal' | 'none';
  timeline: gsap.core.Timeline;
  /** Optional revealed stroke. Must have the same path geometry. */
  trace?: SVGPathElement;
  milestones?: readonly PathMilestone[];
  reduced?: boolean;
  onUpdate?: (frame: PathFrame) => void;
}
export type PathMoveOptions = MoveOptions;

/** Measure each point once. Keep the nearest distance per milestone, not the sampled path. */
function measure(path: SVGPathElement, length: number, milestones: readonly PathMilestone[]) {
  if (!milestones.length) return [];
  const nearest = milestones.map(({ x, y, after = 0 }) => {
    if (![x, y, after].every(Number.isFinite)) throw new Error('Path milestones must be finite');
    return { x, y, after, error: Infinity, distance: 0 };
  });
  // Imported artwork can use huge coordinate systems. Bound work even for those paths.
  const stride = Math.max(2, length / 16384);
  const steps = Math.ceil(length / stride);
  for (let i = 0; i <= steps; i++) {
    const distance = Math.min(length, i * stride);
    const point = path.getPointAtLength(distance);
    for (const item of nearest) {
      const error = (point.x - item.x) ** 2 + (point.y - item.y) ** 2;
      if (error < item.error) {
        item.error = error;
        item.distance = distance;
      }
    }
  }
  return nearest.map(({ distance, after }) => Math.max(0, Math.min(length, distance + after)));
}

function clamp(value: number) {
  if (!Number.isFinite(value)) throw new Error('Path progress must be finite');
  return Math.max(0, Math.min(1, value));
}

/** All inputs use the same SVG coordinate system. Rebuild if the path changes. */
export function createPathMotion({
  path,
  actor,
  timeline,
  trace,
  orientation = 'tangent',
  milestones = [],
  reduced = false,
  onUpdate,
}: PathMotionOptions) {
  const length = path.getTotalLength();
  if (!Number.isFinite(length) || length <= 0)
    throw new Error('Path motion needs a nonempty mounted path');
  const thresholds = onUpdate ? measure(path, length, milestones) : [];
  const track = createTrack(timeline, reduced);
  const proxy = { progress: 0 };
  const render = () => {
    if (track.disposed) return;
    const progress = clamp(proxy.progress),
      distance = progress * length;
    const { x, y } = path.getPointAtLength(distance);
    let transform = `translate(${x},${y})`;
    let angle = 0;
    if (orientation !== 'none' || onUpdate) {
      const a = path.getPointAtLength(Math.max(0, distance - 2));
      const b = path.getPointAtLength(Math.min(length, distance + 2));
      const radians = Math.atan2(b.y - a.y, b.x - a.x);
      angle = (radians * 180) / Math.PI;
      if (orientation === 'horizontal')
        transform += ` scale(${Math.cos(radians) < -1e-6 ? -1 : 1},1)`;
      if (orientation === 'tangent') transform += ` rotate(${angle})`;
    }
    actor.setAttribute('transform', transform);
    actor.dataset.distance = String(distance);
    if (trace) trace.style.strokeDashoffset = String(length - distance);
    if (!onUpdate) return;
    let reached = 0;
    const passed = thresholds.map((threshold) => {
      if (distance < threshold) return false;
      reached++;
      return true;
    });
    onUpdate({ distance, progress, x, y, angle, passed, reached, finished: progress >= 1 });
  };
  if (trace) trace.style.strokeDasharray = String(length);
  render();
  return {
    length,
    set(progress: number) {
      if (track.disposed) throw new Error('Path motion was destroyed');
      proxy.progress = clamp(progress);
      render();
    },
    to(progress: number, { duration = 1, ease = 'none', at }: PathMoveOptions = {}) {
      return track.append({ duration, ease, at }, (duration, ease) =>
        gsap.to(proxy, {
          progress: clamp(progress),
          duration,
          ease,
          immediateRender: false,
          onUpdate: render,
        }),
      );
    },
    destroy: track.destroy,
  };
}
