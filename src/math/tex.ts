import { mathjax } from '@mathjax/src/js/mathjax.js';
import { TeX } from '@mathjax/src/js/input/tex.js';
import { SVG } from '@mathjax/src/js/output/svg.js';
import { LiteElement } from '@mathjax/src/js/adaptors/lite/Element.js';
import { liteAdaptor } from '@mathjax/src/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from '@mathjax/src/js/handlers/html.js';
import { MathJaxTexFont } from '@mathjax/mathjax-tex-font/js/svg.js';
import { mathInk } from './ink.js';
import '@mathjax/src/js/input/tex/ams/AmsConfiguration.js';
import '@mathjax/src/js/input/tex/html/HtmlConfiguration.js';
import '@mathjax/src/js/input/tex/color/ColorConfiguration.js';
import '@mathjax/src/js/input/tex/cancel/CancelConfiguration.js';

// Bundle the font paths with the deck. Typesetting never depends on a CDN,
// an installed font, or a font download in the middle of an animation.
const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const font = new MathJaxTexFont();
const output = new SVG({ fontData: font, fontCache: 'none', linebreaks: { inline: false } });
const mathDocument = mathjax.document('', {
  InputJax: new TeX({ packages: ['base', 'ams', 'html', 'color', 'cancel'] }),
  OutputJax: output,
});
const cache = new Map<string, string>();
export function typeset(tex: string): string {
  const cached = cache.get(tex);
  if (cached) return cached;
  const container = mathDocument.convert(tex, { display: false, em: 16, ex: 8 });
  const svg = adaptor.firstChild(container);
  if (!(svg instanceof LiteElement) || svg.kind !== 'svg')
    throw new Error('MathJax did not return an SVG element');
  const error = adaptor
    .tags(svg, 'g')
    .find((node) => adaptor.getAttribute(node, 'data-mml-node') === 'merror');
  if (error) throw new Error(`MathJax: ${adaptor.textContent(error)} in ${tex}`);
  // Optical ink weight leaves math variants and layout metrics unchanged.
  // Inherit MathJax's stroke color so explicit TeX colors remain correct.
  for (const path of adaptor.tags(svg, 'path')) {
    if (!adaptor.hasAttribute(path, 'data-c')) continue;
    let emphasis = false;
    for (let node: LiteElement | null = path; node && node !== svg; node = adaptor.parent(node))
      if (adaptor.getAttribute(node, 'data-math-emphasis') === 'strong') emphasis = true;
    adaptor.setAttribute(
      path,
      'stroke-width',
      String(emphasis ? mathInk.emphasis : mathInk.normal),
    );
    adaptor.setAttribute(path, 'stroke-linejoin', 'round');
    adaptor.setAttribute(path, 'paint-order', 'stroke fill');
  }
  adaptor.setAttribute(svg, 'data-math-font', 'tex');
  // MathJax emits ex units; express its 1000-unit font geometry in em instead,
  // so Jost's different x-height cannot change the equation's size or baseline.
  const [, y, width, height] = adaptor.getAttribute(svg, 'viewBox').split(/\s+/).map(Number);
  adaptor.setAttribute(svg, 'width', `${width / 1000}em`);
  adaptor.setAttribute(svg, 'height', `${height / 1000}em`);
  adaptor.setAttribute(svg, 'style', `vertical-align:${-(height + y) / 1000}em;overflow:visible`);
  adaptor.setAttribute(svg, 'aria-label', tex.replace(/\\data\{[^}]*\}/g, ''));
  const html = adaptor.outerHTML(container);
  if (cache.size >= 512) cache.delete(cache.keys().next().value!);
  cache.set(tex, html);
  return html;
}
