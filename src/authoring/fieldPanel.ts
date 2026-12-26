import { svgEl } from '../core/dom.js';
import { createLabel } from './diagram.js';
import type { SvgAttributes } from './diagram.js';
import type { Rect } from '../core/geom.js';
import { rectAnchor } from './anchors.js';

export interface FieldPanelOptions {
  mount: SVGElement;
  bounds: Rect;
  title: string;
  rows: readonly { name: string; value: string }[];
  /** All offsets are local to bounds. Text coordinates are SVG baselines. */
  layout: {
    titleY: number;
    /** Omit to render a clean panel without a horizontal hairline divider. */
    dividerY?: number;
    inset: number;
    firstRowY: number;
    rowGap: number;
    nameX: number;
    valueX: number;
  };
  style?: Partial<
    Record<'root' | 'outline' | 'title' | 'divider' | 'name' | 'value', SvgAttributes>
  >;
}

/** A stationary panel with separately addressable field names and values.
 * Content, theme, spacing, highlights and animation belong to its consumer.
 */
export function createFieldPanel({
  mount,
  bounds: { x, y, w, h },
  title,
  rows: specs,
  layout,
  style = {},
}: FieldPanelOptions) {
  if (new Set(specs.map((row) => row.name)).size !== specs.length)
    throw new Error('Duplicate field name');
  const element = svgEl('g', style.root);
  const outline = svgEl('rect', { ...style.outline, x, y, width: w, height: h });
  element.append(outline);
  const heading = createLabel(element, {
    x: x + w / 2,
    y: y + layout.titleY,
    text: title,
    attributes: { 'text-anchor': 'middle', ...style.title },
  });
  const divider =
    layout.dividerY === undefined
      ? undefined
      : svgEl('line', {
          'data-role': 'rule',
          ...style.divider,
          x1: x + layout.inset,
          x2: x + w - layout.inset,
          y1: y + layout.dividerY,
          y2: y + layout.dividerY,
        });
  if (divider) element.append(divider);
  const body = svgEl('g');
  element.append(body);
  const rows = specs.map((spec, i) => {
    const row = svgEl('g');
    const baseline = y + layout.firstRowY + i * layout.rowGap;
    const name = createLabel(row, {
      x: x + layout.nameX,
      y: baseline,
      text: spec.name,
      attributes: style.name,
    });
    const value = createLabel(row, {
      x: x + layout.valueX,
      y: baseline,
      text: spec.value,
      attributes: style.value,
    });
    body.append(row);
    return { element: row, name, value };
  });
  mount.append(element);
  const fields = new Map(specs.map((spec, i) => [spec.name, rows[i]]));
  const field = (name: string) => {
    const row = fields.get(name);
    if (!row) throw new Error(`Unknown field: ${name}`);
    return row;
  };
  return {
    element,
    outline,
    title: heading,
    divider,
    body,
    rows,
    field,
    anchor: (side: Parameters<typeof rectAnchor>[1], offset?: number) =>
      rectAnchor(outline, side, offset),
    destroy: () => element.remove(),
  };
}
