import { math } from './render.js';
import { mathInk } from './ink.js';

export interface SvgMathBindingOptions {
  fontSize: number;
  anchor?: 'start' | 'middle' | 'end';
  alignment?: 'baseline' | 'center';
  /** Optical ink weight for diagram-sized math. Does not change glyph metrics. */
  weight?: 'normal' | 'medium';
}

/** Retain a diagram label while independently moving/fading its outer group.
 * Only changed TeX replaces glyphs. SVG font geometry is scaled uniformly;
 * neither content updates nor positioning own the host's opacity. */
export function bindSvgMath(
  host: SVGElement,
  { fontSize, anchor = 'middle', alignment = 'baseline', weight = 'medium' }: SvgMathBindingOptions,
) {
  if (!(fontSize > 0)) throw new RangeError('SVG math font size must be positive');
  let previous: string | undefined;
  host.setAttribute('data-retained-math', 'true');
  host.setAttribute('data-diagram-math', 'true');
  host.setAttribute('data-math-size', String(fontSize));
  return {
    update(tex: string) {
      if (tex === previous) return;
      const template = document.createElement('template');
      template.innerHTML = math(tex);
      const svg = template.content.querySelector('svg')!;
      for (const path of svg.querySelectorAll('path[data-c]')) {
        const ink = path.closest('[data-math-emphasis="strong"]')
          ? mathInk.emphasis
          : weight === 'medium'
            ? mathInk.diagram
            : 0;
        path.setAttribute('stroke-width', String(ink));
        path.setAttribute('stroke-linejoin', 'round');
        path.setAttribute('paint-order', 'stroke fill');
      }
      const [, top, width, height] = svg.getAttribute('viewBox')!.split(/\s+/).map(Number);
      const scale = fontSize / 1000,
        w = width * scale,
        h = height * scale;
      svg.setAttribute('width', String(w));
      svg.setAttribute('height', String(h));
      svg.setAttribute('x', String(anchor === 'start' ? 0 : anchor === 'end' ? -w : -w / 2));
      svg.setAttribute('y', String(alignment === 'baseline' ? top * scale : -h / 2));
      host.replaceChildren(svg);
      host.setAttribute('data-math-tex', tex);
      host.setAttribute('aria-label', tex);
      previous = tex;
    },
  };
}
