import { svgEl } from '../core/dom.js';
import { bindTextToBox } from '../core/textBox.js';
import type { TextBoxPlacement } from '../core/textBox.js';
import type { SvgAttributes } from './diagram.js';

export interface CenteredLabelOptions extends TextBoxPlacement {
  text: string;
  attributes?: SvgAttributes;
}

/** A retained label centered in explicit bounds. Existing createLabel callers
 * keep their authored baselines; use this when the bounds should own x/y. */
export function createCenteredLabel(
  mount: SVGElement,
  { text, attributes, ...initial }: CenteredLabelOptions,
) {
  if (
    ['x', 'y', 'dx', 'dy', 'rotate', 'textLength', 'transform'].some(
      (key) => attributes?.[key] !== undefined,
    )
  )
    throw new Error('Centered label coordinates belong to its bounds');
  const element = svgEl('text', attributes);
  element.textContent = text;
  mount.append(element);
  let placement = initial;
  let layout: ReturnType<typeof bindTextToBox>;
  try {
    layout = bindTextToBox(element, placement);
  } catch (error) {
    element.remove();
    throw error;
  }
  return {
    element,
    update(next: Partial<CenteredLabelOptions>) {
      if (
        ['x', 'y', 'dx', 'dy', 'rotate', 'textLength', 'transform'].some(
          (key) => next.attributes?.[key] !== undefined,
        )
      )
        throw new Error('Centered label coordinates belong to its bounds');
      for (const [name, value] of Object.entries(next.attributes ?? {})) {
        if (element.getAttribute(name) !== String(value)) element.setAttribute(name, String(value));
      }
      if (next.text !== undefined && element.textContent !== next.text)
        element.textContent = next.text;
      placement = {
        bounds: next.bounds ?? placement.bounds,
        align: next.align ?? placement.align,
        inset: next.inset ?? placement.inset,
      };
      layout.place(placement);
      if (next.text !== undefined || next.attributes) layout.refresh();
    },
    refresh: layout.refresh,
    destroy() {
      layout.destroy();
      element.remove();
    },
  };
}
