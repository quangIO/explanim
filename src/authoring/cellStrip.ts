import { svgEl } from '../core/dom.js';
import { createLabel } from './diagram.js';
import { createCenteredLabel } from './centeredLabel.js';
import type { SvgAttributes } from './diagram.js';
import { rectAnchor } from './anchors.js';

export interface CellStripOptions<Key extends string> {
  mount: SVGElement;
  x: number;
  y: number;
  items: readonly { key: Key; value: string; label?: string }[];
  cell: { width: number; height: number; gap: number; valueY?: number; labelY?: number };
  style?: Partial<Record<'root' | 'cell' | 'outline' | 'value' | 'label', SvgAttributes>>;
}

/** A keyed row of centered values with aligned captions and retained handles.
 * No byte interpretation, palette, automatic shrinking or animation ownership. */
export function createCellStrip<Key extends string>({
  mount,
  x,
  y,
  items,
  cell,
  style = {},
}: CellStripOptions<Key>) {
  if (new Set(items.map((i) => i.key)).size !== items.length || items.some((i) => !i.key.trim()))
    throw new Error('Cell keys must be unique and nonempty');
  if (
    ![x, y, cell.width, cell.height, cell.gap, cell.valueY ?? 0, cell.labelY ?? 0].every(
      Number.isFinite,
    ) ||
    cell.width <= 0 ||
    cell.height <= 0 ||
    cell.gap < 0
  )
    throw new Error('Invalid cell strip geometry');
  if (items.some((i) => i.label !== undefined) && cell.labelY === undefined)
    throw new Error('Labeled cells need a label baseline');
  const element = svgEl('g', style.root);
  mount.append(element);
  const centered: ReturnType<typeof createCenteredLabel>[] = [];
  const cells = items.map((item, i) => {
    const cx = x + i * (cell.width + cell.gap),
      g = svgEl('g', {
        ...style.cell,
        transform: `translate(${cx} ${y})`,
        'data-cell-key': item.key,
      });
    const outline = svgEl('rect', {
      ...style.outline,
      x: 0,
      y: 0,
      width: cell.width,
      height: cell.height,
    });
    g.append(outline);
    element.append(g);
    const centeredValue =
      cell.valueY === undefined
        ? createCenteredLabel(g, {
            bounds: { x: 0, y: 0, w: cell.width, h: cell.height },
            text: item.value,
            attributes: style.value,
          })
        : undefined;
    if (centeredValue) centered.push(centeredValue);
    const value =
      centeredValue?.element ??
      createLabel(g, {
        x: cell.width / 2,
        y: cell.valueY!,
        text: item.value,
        attributes: { 'text-anchor': 'middle', ...style.value },
      });
    const label =
      item.label === undefined
        ? undefined
        : createLabel(g, {
            x: cell.width / 2,
            y: cell.labelY!,
            text: item.label,
            attributes: { 'text-anchor': 'middle', ...style.label },
          });
    return {
      key: item.key,
      element: g,
      outline,
      value,
      label,
      x: cx,
      y,
      anchor: (side: Parameters<typeof rectAnchor>[1], offset?: number) =>
        rectAnchor(outline, side, offset),
      update(next: { value?: string; label?: string }) {
        if (next.label !== undefined && !label)
          throw new Error(`Cell ${item.key} has no label slot`);
        if (next.value !== undefined) {
          if (centeredValue) centeredValue.update({ text: next.value });
          else if (value.textContent !== next.value) value.textContent = next.value;
        }
        if (label && next.label !== undefined && label.textContent !== next.label)
          label.textContent = next.label;
      },
    };
  });
  const keyed = new Map(cells.map((c) => [c.key, c]));
  return {
    element,
    cells,
    cell(key: Key) {
      const value = keyed.get(key);
      if (!value) throw new Error(`Unknown cell: ${key}`);
      return value;
    },
    destroy() {
      for (const value of centered) value.destroy();
      element.remove();
    },
  };
}
