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

import { eases } from './eases.js';

export interface DrawStrokeOptions {
  duration?: number;
  ease?: string;
  at?: gsap.Position;
  reduced?: boolean;
}

/** Draw an outline along its length. Like `reveal`, it is hidden from now until its entrance.
 * An authored dash pattern returns once the line is complete. */
export function drawStroke(
  timeline: gsap.core.Timeline,
  element: SVGGeometryElement,
  { duration = 0.65, ease = eases.enter, at, reduced = false }: DrawStrokeOptions = {},
) {
  const length = element.getTotalLength();
  if (!(length > 0)) throw new Error('Only a line with some length can be drawn');
  const stroke = { drawn: 0 };
  const render = () => {
    const { drawn } = stroke;
    element.style.strokeDasharray = drawn < 1 ? `${length * drawn} ${length}` : '';
  };
  render();
  return timeline.to(
    stroke,
    { drawn: 1, duration: reduced ? 0.001 : duration, ease, onUpdate: render },
    at,
  );
}
