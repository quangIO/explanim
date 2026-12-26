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

/** Attributes for a shape that a handoff redraws outside its scene, in screen units. */
export type ScreenPaint = Record<string, string | number>;

/** Opacity through every ancestor up to the layer. */
export function effectiveOpacity(element: Element, layer: Element): number {
  let opacity = 1;
  for (let node: Element | null = element; node; node = node.parentElement) {
    opacity *= Number(getComputedStyle(node).opacity);
    if (node === layer) break;
  }
  return opacity;
}

/** Scale a numeric CSS dasharray string; returns undefined for "none" or invalid values. */
export function scaleDasharray(raw: string, scale: number): string | undefined {
  if (!raw || raw === 'none') return undefined;
  const parts = raw
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((token) => Number.parseFloat(token));
  if (!parts.length || parts.some((n) => !Number.isFinite(n) || n < 0)) return undefined;
  return parts.map((n) => String(+(n * scale).toFixed(4))).join(' ');
}

export function screenPaint(
  element: SVGGraphicsElement,
  layer: Element,
  { a, b, c, d }: DOMMatrix,
): ScreenPaint {
  const css = getComputedStyle(element);
  const fixed = css.vectorEffect === 'non-scaling-stroke';
  const scale = fixed ? 1 : Math.sqrt(Math.abs(a * d - b * c)) || 1;
  return {
    // A line has no inside, whatever its computed fill says.
    fill: element instanceof SVGLineElement ? 'none' : css.fill,
    'fill-opacity': css.fillOpacity,
    stroke: css.stroke,
    'stroke-opacity': css.strokeOpacity,
    'stroke-width': (parseFloat(css.strokeWidth) || 0) * scale,
    'stroke-linecap': css.strokeLinecap,
    'stroke-linejoin': css.strokeLinejoin,
    'stroke-dasharray': scaleDasharray(css.strokeDasharray, scale) ?? 'none',
    opacity: effectiveOpacity(element, layer),
  };
}

/** The paint one shape starts and ends with. `none` cannot be interpolated, so a fill or stroke
 * that only one scene has fades in or out. */
export function matchPaint(from: ScreenPaint, to: ScreenPaint): [ScreenPaint, ScreenPaint] {
  const [start, end] = [{ ...from }, { ...to }];
  for (const name of ['fill', 'stroke']) {
    if (start[name] === 'none') Object.assign(start, { [name]: end[name], [`${name}-opacity`]: 0 });
    if (end[name] === 'none') Object.assign(end, { [name]: start[name], [`${name}-opacity`]: 0 });
  }
  return [start, end];
}
