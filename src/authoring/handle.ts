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

import { carry, type ContinuityOptions } from '../core/continuity.js';
import { svgEl } from '../core/dom.js';
import type { Pt, Rect } from '../core/geom.js';

/** Theme colors by role. Pass a tone instead of a CSS value so a theme can restyle every scene. */
export type Tone =
  | 'ink'
  | 'muted'
  | 'faint'
  | 'cool'
  | 'accent'
  | 'good'
  | 'danger'
  | 'violet'
  | 'rule'
  | 'rule-strong'
  | 'surface'
  | 'surface-deep'
  | 'bg'
  | 'none';
export type StrokeWeight = 'thin' | 'base' | 'strong' | number;

export const toneVar = (tone: Tone) => (tone === 'none' ? 'none' : `var(--${tone})`);
export const strokeVar = (weight: StrokeWeight) =>
  typeof weight === 'number' ? weight : `var(--stroke-${weight})`;

/** Anything with one outermost node: that node is what you show, place, measure or connect. */
export type Target =
  | Element
  | {
      readonly element: Element;
      /** The part that arrows meet, when it is not the whole node. */
      readonly port?: Element;
    };
export const elementOf = (target: Target) =>
  (target instanceof Element ? target : target.element) as SVGElement | HTMLElement;

/** A continuity key, with options when the match needs more than a name. */
export type Carry = string | ({ key: string } & ContinuityOptions);
export function applyCarry(element: Element, value?: Carry): void {
  if (typeof value === 'string') carry(element, value);
  else if (value) {
    const { key, ...options } = value;
    carry(element, key, options);
  }
}

export interface NodeHandle<T extends SVGGraphicsElement = SVGGraphicsElement> {
  readonly element: T;
  /** Set any SVG attribute, for geometry that changes on every frame. */
  attr(name: string, value: string | number): this;
  opacity(value: number): this;
  /** Repaint in the theme's colors: a line's stroke, a dot's fill, a formula's ink. */
  tone(tone: Tone): this;
  /** Translate an element that is drawn around its own origin. */
  at(x: number, y: number): this;
}

export const round = (value: number) => +value.toFixed(2);

export function handle<T extends SVGGraphicsElement>(
  element: T,
  paint: 'fill' | 'stroke' | 'color' = 'fill',
): NodeHandle<T> {
  return {
    element,
    attr(name, value) {
      element.setAttribute(name, String(value));
      return this;
    },
    opacity(value) {
      element.style.opacity = String(value);
      return this;
    },
    tone(tone) {
      element.setAttribute(paint, toneVar(tone));
      return this;
    },
    at(x, y) {
      element.setAttribute('transform', `translate(${round(x)} ${round(y)})`);
      return this;
    },
  };
}

/** Create an element, leaving out attributes that are undefined. */
export function draw<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | number | undefined>,
): SVGElementTagNameMap[K] {
  const given = Object.entries(attributes).filter(([, value]) => value !== undefined);
  return svgEl(tag, Object.fromEntries(given) as Record<string, string | number>);
}

/** A mounted node, or a rectangle or point already in the coordinates you are drawing in. */
export type BoxTarget = Target | Rect | Pt;

/** Bounds in the coordinates of `space`, through every transform between the two. HTML and SVG
 * layers share one stage, so either can be measured against the other. */
export function boundsOf(target: BoxTarget, space: SVGGraphicsElement): Rect {
  if (!(target instanceof Element) && !('element' in target)) {
    const { x, y, w = 0, h = 0 } = target as Pt & Partial<Rect>;
    return { x, y, w, h };
  }
  const element = elementOf(target);
  const screen = space.getScreenCTM();
  if (!element.isConnected || !screen) throw new Error('Mount an element before measuring it');
  const svg = element instanceof SVGGraphicsElement;
  const { x, y, width, height } = svg ? element.getBBox() : element.getBoundingClientRect();
  const matrix = screen.inverse();
  const toSpace = svg ? matrix.multiply(element.getScreenCTM()!) : matrix;
  const corners = [
    [x, y],
    [x + width, y],
    [x, y + height],
    [x + width, y + height],
  ].map(([cx, cy]) => new DOMPoint(cx, cy).matrixTransform(toSpace));
  const left = Math.min(...corners.map((p) => p.x));
  const top = Math.min(...corners.map((p) => p.y));
  return {
    x: left,
    y: top,
    w: Math.max(...corners.map((p) => p.x)) - left,
    h: Math.max(...corners.map((p) => p.y)) - top,
  };
}
