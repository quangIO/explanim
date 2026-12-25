import { math } from './render.js';
import { mathInk } from './ink.js';

export type MathRole = 'main' | 'reference' | 'detail';
export interface MathRow {
  role: MathRole;
  tex: string;
  align?: 'start' | 'center' | 'end';
  y: number;
  height: number;
  fontSize: number;
  className?: string;
  /** Give selected semantic keys stronger ink; other ink stays visible at 38%. */
  focus?: readonly string[];
}
export interface MathViewOptions {
  mount: HTMLElement;
  x: number;
  y: number;
  width: number;
  height: number;
  rows: readonly MathRow[];
  visible?: boolean;
  className?: string;
}

/** Compose measured MathJax rows without any fixed dimensions or styling.
 * Mount before createMathMotion; await document.fonts.ready before measuring.
 */
export function createMathView(options: MathViewOptions) {
  const { mount, x, y, width, height } = options;
  if (!(width > 0 && height > 0)) throw new Error('Math view needs positive dimensions');
  const element = document.createElement('div');
  element.dataset.mathView = '';
  if (options.className) element.className = options.className;
  Object.assign(element.style, {
    position: 'absolute',
    left: `${x}px`,
    top: `${y}px`,
    width: `${width}px`,
    height: `${height}px`,
    opacity: options.visible ? '1' : '0',
  });
  const rows: Partial<Record<MathRole, HTMLDivElement>> = {};
  for (const spec of options.rows) {
    if (rows[spec.role]) throw new Error(`Duplicate math role: ${spec.role}`);
    const row = document.createElement('div');
    row.dataset.mathRole = spec.role;
    if (spec.className) row.className = spec.className;
    Object.assign(row.style, {
      position: 'absolute',
      left: '0',
      top: `${spec.y}px`,
      width: `${width}px`,
      height: `${spec.height}px`,
      fontSize: `${spec.fontSize}px`,
      display: 'flex',
      alignItems: 'center',
      justifyContent:
        spec.align === 'start' ? 'flex-start' : spec.align === 'end' ? 'flex-end' : 'center',
    });
    row.innerHTML = math(String.raw`\displaystyle ${spec.tex}`);
    if (spec.focus) {
      for (const leaf of row.querySelectorAll<SVGElement>('path, rect, line, polyline')) {
        let selected = false;
        for (let node: Element | null = leaf; node && node !== row; node = node.parentElement) {
          if (spec.focus.includes(node.getAttribute('data-math-key') || '')) selected = true;
        }
        leaf.style.opacity = selected ? '1' : '.38';
        if (selected && leaf.hasAttribute('data-c'))
          leaf.setAttribute('stroke-width', String(mathInk.emphasis));
      }
    }
    element.append(row);
    rows[spec.role] = row;
  }
  mount.append(element);
  return { element, rows, destroy: () => element.remove() };
}

/** Fit a sequence's related rows to one shared font size; never squash glyphs. */
export function fitMathRows(rows: readonly HTMLElement[], options: { fitHeight?: boolean } = {}) {
  if (!rows.length) return;
  let size = Infinity;
  for (const row of rows) {
    const available = row.getBoundingClientRect().width;
    const content = row.firstElementChild?.getBoundingClientRect().width ?? 0;
    if (!(available > 0 && content > 0)) throw new Error('Mount math rows before fitting');
    const font = parseFloat(getComputedStyle(row).fontSize);
    size = Math.min(size, font, (font * available) / content);
    if (options.fitHeight) {
      const availableHeight = row.getBoundingClientRect().height;
      const inkHeight = row.querySelector('svg')?.getBoundingClientRect().height ?? 0;
      if (availableHeight > 0 && inkHeight > 0)
        size = Math.min(size, (font * availableHeight) / inkHeight);
    }
  }
  rows.forEach((row) => {
    row.style.fontSize = `${size}px`;
  });
  return size;
}
