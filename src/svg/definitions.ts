import { svgEl } from '../core/dom.js';

// Fragment references share the whole document, even across separate SVG roots.
let serial = 0;
export function definitionId(name: string) {
  return `explanim-${name}-${++serial}`;
}

export function arrowhead(defs: SVGDefsElement, className: string, refX = 9) {
  const id = definitionId('arrow');
  const marker = svgEl('marker', {
    id,
    viewBox: '0 0 10 10',
    refX,
    refY: 5,
    markerWidth: 7,
    markerHeight: 7,
    orient: 'auto-start-reverse',
  });
  marker.append(svgEl('path', { d: 'M0,0 L10,5 L0,10 z', class: className }));
  defs.append(marker);
  return `url(#${id})`;
}
