import { svgEl } from '../core/dom.js';
import { bindSvgMath } from './svgBinding.js';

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
