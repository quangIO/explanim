import {
  applyCarry,
  handle,
  toneVar,
  type Carry,
  type NodeHandle,
  type Tone,
} from '../authoring/handle.js';
import { CAP } from '../authoring/layout.js';
import { svgEl } from '../core/dom.js';
import { mathPieces } from './render.js';
import { bindSvgMath } from './svgBinding.js';

export interface MathLabelOptions {
  /** Where the formula's center line and `anchor` sit. Leave out to place it afterwards. */
  x?: number;
  y?: number;
  size?: number;
  tone?: Tone;
  anchor?: 'start' | 'middle' | 'end';
  carry?: Carry;
}
export interface MathLabel extends NodeHandle<SVGGElement> {
  set(tex: string): this;
}

/** Typeset a formula in a scene or group. It moves, fades and stacks like any other label. */
export function mathLabel(
  canvas: { readonly element: SVGElement },
  tex: string,
  { x = 0, y = 0, size = 24, tone = 'ink', anchor = 'middle', carry }: MathLabelOptions = {},
): MathLabel {
  const element = svgEl('g', { color: toneVar(tone) });
  applyCarry(element, carry);
  const ink = bindSvgMath(element, {
    fontSize: size,
    anchor,
    alignment: 'center',
    weight: 'medium',
  });
  canvas.element.append(element);
  const label = Object.assign(handle(element, 'color'), {
    set(next: string) {
      ink.update(next);
      return label;
    },
  });
  return label.at(x, y).set(tex);
}

export interface RichLabelOptions extends MathLabelOptions {
  weight?: number;
  /** `'central'` centers the cap height on `y` instead of resting the baseline there. */
  baseline?: 'auto' | 'central';
}

/** Prose with inline `$...$` math on one baseline, in the syntax of `richCaption`. Words keep the
 * theme's font; only the notation is typeset. `y` is the baseline unless `baseline` is `'central'`. */
export function richLabel(
  canvas: { readonly element: SVGElement },
  content: string,
  {
    x = 0,
    y = 0,
    size = 20,
    weight,
    tone = 'ink',
    anchor = 'middle',
    baseline = 'auto',
    carry,
  }: RichLabelOptions = {},
): MathLabel {
  const element = svgEl('g', { color: toneVar(tone) });
  applyCarry(element, carry);
  const line = svgEl('g');
  element.append(line);
  canvas.element.append(element);
  let shown: string | undefined;
  const label = Object.assign(handle(element, 'color'), {
    set(next: string) {
      if (next === shown) return label;
      shown = next;
      line.replaceChildren();
      let width = 0;
      mathPieces(next).forEach((piece, i) => {
        if (!piece) return;
        if (i % 2) {
          const formula = svgEl('g', { transform: `translate(${width} 0)` });
          line.append(formula);
          // The formula's lower case is a little smaller than the text's.
          bindSvgMath(formula, { fontSize: size * 1.04, anchor: 'start' }).update(piece);
          width += Number(formula.querySelector('svg')!.getAttribute('width'));
        } else {
          const text = svgEl('text', { x: width, fill: 'currentColor', 'font-size': size });
          if (weight) text.setAttribute('font-weight', String(weight));
          text.style.whiteSpace = 'pre';
          text.textContent = piece;
          line.append(text);
          width += text.getComputedTextLength();
        }
      });
      const shift = { start: 0, middle: width / 2, end: width }[anchor];
      const dy = baseline === 'central' ? +(size * (CAP / 2)).toFixed(2) : 0;
      line.setAttribute('transform', `translate(${-shift} ${dy})`);
      return label;
    },
  });
  return label.at(x, y).set(content);
}

/** Retained MathJax ink in diagram coordinates; theme and geometry are explicit. */
export function createDiagramMath(
  parent: SVGElement,
  x: number,
  y: number,
  tex: string,
  size = 30,
  color = 'currentColor',
  alignment: 'center' | 'baseline' = 'center',
) {
  const element = svgEl('g', {
    transform: `translate(${x} ${y})`,
    color,
    'data-diagram-math': 'true',
    'aria-label': tex,
  });
  bindSvgMath(element, { fontSize: size, alignment }).update(tex);
  parent.append(element);
  return element;
}

/** Baseline-aligned terms with reserved substitution space and measured gaps. */
export function createDiagramMathRow(
  parent: SVGElement,
  x: number,
  baseline: number,
  terms: readonly {
    tex: string;
    reserve?: string;
    color?: string;
  }[],
  size = 32,
  gap = size / 4,
) {
  const items = terms.map((term, index) => {
    const element = createDiagramMath(parent, 0, baseline, term.tex, size, term.color, 'baseline');
    element.dataset.mathRowTerm = String(index);
    const widthOf = (node: SVGGElement) => Number(node.querySelector('svg')!.getAttribute('width'));
    const reserve = term.reserve
      ? createDiagramMath(parent, 0, baseline, term.reserve, size)
      : null;
    const width = Math.max(widthOf(element), reserve ? widthOf(reserve) : 0);
    reserve?.remove();
    return { element, width, x: 0, baseline };
  });
  let left =
    x -
    (items.reduce((sum, item) => sum + item.width, 0) + Math.max(0, items.length - 1) * gap) / 2;
  for (const item of items) {
    item.x = left + item.width / 2;
    item.element.setAttribute('transform', `translate(${item.x} ${baseline})`);
    left += item.width + gap;
  }
  return items;
}
