// Copyright 2026 The Explanim Authors
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

import type { Rect } from '../core/geom.js';
import { lerp } from './numeric.js';

/** Stage units, or a share of whatever the fixed tracks leave over. */
export type TrackSize = number | `${number}fr`;
/** An edge, the middle, or a 0..1 position between the two edges. */
export type Alignment = 'start' | 'center' | 'end' | number;

/** A rectangle that divides into smaller ones. Pure geometry; it never touches the DOM. */
export interface Region extends Rect {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  readonly cx: number;
  readonly cy: number;
  /** Side by side: a count of equal columns, or named sizes. */
  cols(count: number, options?: { gap?: number }): Region[];
  cols<K extends string>(
    sizes: Record<K, TrackSize>,
    options?: { gap?: number },
  ): Record<K, Region>;
  /** Top to bottom: a count of equal rows, or named sizes. */
  rows(count: number, options?: { gap?: number }): Region[];
  rows<K extends string>(
    sizes: Record<K, TrackSize>,
    options?: { gap?: number },
  ): Record<K, Region>;
  pad(inset: { x?: number; y?: number } & Partial<Record<Edge, number>>): Region;
  /** A smaller box inside this one. An omitted size fills that axis. */
  align(box: { w?: number; h?: number; x?: Alignment; y?: Alignment }): Region;
  shift(dx: number, dy: number): Region;
}
type Edge = 'left' | 'right' | 'top' | 'bottom';

/** Fixed sizes first, then the remainder in proportion to each `fr`. */
export function resolveTracks(total: number, sizes: readonly TrackSize[], gap = 0) {
  const share = (size: TrackSize) => (typeof size === 'string' ? parseFloat(size) : 0);
  const fixed = sizes.reduce<number>((sum, s) => sum + (typeof s === 'number' ? s : 0), 0);
  const shares = sizes.reduce<number>((sum, s) => sum + share(s), 0);
  const unit = Math.max(0, total - fixed - gap * (sizes.length - 1)) / (shares || 1);
  let start = 0;
  return sizes.map((s) => {
    const track = { start, size: typeof s === 'number' ? s : share(s) * unit };
    start += track.size + gap;
    return track;
  });
}

const offset = (align: Alignment, free: number) =>
  free * (typeof align === 'number' ? align : { start: 0, center: 0.5, end: 1 }[align]);

/** Named regions of the mounted slide, for the inspector's overlay. */
export type RegionLog = Map<string, Rect>;
const logs = new WeakMap<Element, RegionLog>();
export const stageRegions = (stage: Element): RegionLog => logs.get(stage) ?? new Map();
export function logRegions(stage: Element): RegionLog {
  const log: RegionLog = new Map();
  logs.set(stage, log);
  return log;
}

/** A layout region over any rectangle. Named columns and rows show up in `?debug=1`. */
export function region({ x, y, w, h }: Rect, log?: RegionLog, name = ''): Region {
  if (name) log?.set(name, { x, y, w, h });
  const child = (rect: Rect, key = '') => region(rect, log, key && name ? `${name}.${key}` : key);

  function divide(
    axis: 'x' | 'y',
    sizes: number | Record<string, TrackSize>,
    { gap = 0 }: { gap?: number } = {},
  ) {
    const names = typeof sizes === 'number' ? [] : Object.keys(sizes);
    const tracks =
      typeof sizes === 'number' ? Array<TrackSize>(sizes).fill('1fr') : Object.values(sizes);
    const cells = resolveTracks(axis === 'x' ? w : h, tracks, gap).map(({ start, size }, i) =>
      child(
        axis === 'x' ? { x: x + start, y, w: size, h } : { x, y: y + start, w, h: size },
        names[i],
      ),
    );
    const result = names.length
      ? Object.fromEntries(names.map((key, i) => [key, cells[i]]))
      : cells;
    return result as Region[] & Record<string, Region>;
  }

  return {
    x,
    y,
    w,
    h,
    left: x,
    right: x + w,
    top: y,
    bottom: y + h,
    cx: x + w / 2,
    cy: y + h / 2,
    cols: (sizes: number | Record<string, TrackSize>, options?: { gap?: number }) =>
      divide('x', sizes, options),
    rows: (sizes: number | Record<string, TrackSize>, options?: { gap?: number }) =>
      divide('y', sizes, options),
    pad({ x: px = 0, y: py = 0, left = px, right = px, top = py, bottom = py }) {
      return child({
        x: x + left,
        y: y + top,
        w: Math.max(0, w - left - right),
        h: Math.max(0, h - top - bottom),
      });
    },
    align({ w: width = w, h: height = h, x: ax = 'center', y: ay = 'center' }) {
      return child({
        x: x + offset(ax, w - width),
        y: y + offset(ay, h - height),
        w: width,
        h: height,
      });
    },
    shift: (dx, dy) => child({ x: x + dx, y: y + dy, w, h }),
  };
}

/** Interpolate each edge between two rectangles, returning a `Region` ready for `rect.set`. */
export function lerpRegion(from: Rect, to: Rect, t: number): Region {
  return region({
    x: lerp(from.x, to.x, t),
    y: lerp(from.y, to.y, t),
    w: lerp(from.w, to.w, t),
    h: lerp(from.h, to.h, t),
  });
}
