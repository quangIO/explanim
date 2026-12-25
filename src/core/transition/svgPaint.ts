const SVG_NS = 'http://www.w3.org/2000/svg';
const NON_PAINT = new Set(['defs', 'title', 'desc', 'metadata']);
const UNSUPPORTED = new Set([
  'foreignObject',
  'image',
  'script',
  'animate',
  'animateMotion',
  'animateTransform',
  'set',
]);
const PAINT = [
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-opacity',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stroke-dasharray',
  'stroke-dashoffset',
  'vector-effect',
  'paint-order',
  'clip-rule',
  'clip-path',
  'mask',
  'filter',
  'marker-start',
  'marker-mid',
  'marker-end',
  'color',
  'color-interpolation',
  'color-interpolation-filters',
  'stop-color',
  'stop-opacity',
  'flood-color',
  'flood-opacity',
  'lighting-color',
  'visibility',
  'mix-blend-mode',
  'isolation',
  'shape-rendering',
  'text-rendering',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'font-stretch',
  'font-variant',
  'font-feature-settings',
  'font-variation-settings',
  'font-kerning',
  'letter-spacing',
  'word-spacing',
  'text-anchor',
  'dominant-baseline',
  'alignment-baseline',
  'text-transform',
  'white-space',
  'writing-mode',
  'text-orientation',
  'text-decoration',
  'overflow',
  'd',
  'x',
  'y',
  'width',
  'height',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
] as const;
// Presentation attributes are only a fallback for computed CSS. Comparing
// both makes an animated opacity/style disagree with identical static paint.
const COMPUTED_ATTRIBUTES = new Set<string>([...PAINT, 'opacity', 'transform', 'display']);

/** Conservative paint identity for an already semantically matched SVG object.
 * Root placement/opacity belong to the handoff. Descendant geometry, computed
 * paint, local clip/mask definitions and text must agree. Invisible branches
 * do not contribute; unsupported/external content keeps the normal transition.
 */
export function svgPaintSignature(element: Element): string | undefined {
  if (element.namespaceURI !== SVG_NS) return;
  // Effects on an outer group can depend on siblings or on a different local
  // coordinate system. A child-only comparison cannot establish that paint.
  for (
    let parent = element.parentElement;
    parent?.namespaceURI === SVG_NS;
    parent = parent.parentElement
  ) {
    const css = getComputedStyle(parent);
    if (
      css.clipPath !== 'none' ||
      css.maskImage !== 'none' ||
      css.filter !== 'none' ||
      css.mixBlendMode !== 'normal' ||
      css.isolation === 'isolate' ||
      (parent instanceof SVGSVGElement && parent.ownerSVGElement && css.overflow !== 'visible')
    )
      return;
  }
  let count = 0;
  const active = new Set<Element>();
  const refs = new Map<Element, string>();
  const unavailable = Symbol('unsupported SVG paint');
  const reference = (value: string): string => {
    let id: string;
    if (value.startsWith('#')) id = value.slice(1);
    else {
      const url = new URL(value, document.baseURI);
      if (!url.hash || url.href.split('#')[0] !== location.href.split('#')[0]) throw unavailable;
      id = decodeURIComponent(url.hash.slice(1));
    }
    const target = document.getElementById(id);
    if (!target || active.has(target)) throw unavailable;
    let paint = refs.get(target);
    if (paint === undefined) {
      active.add(target);
      paint = JSON.stringify(visit(target, false, true));
      active.delete(target);
      refs.set(target, paint);
    }
    return paint;
  };
  const normalize = (value: string) =>
    value.replace(
      /url\(\s*(['"]?)([^)'"\s]+)\1\s*\)/g,
      (_match, _quote, url: string) => `url(${reference(url)})`,
    );
  const visit = (node: Element, root = false, definition = false): unknown => {
    if (++count > 1024 || node.namespaceURI !== SVG_NS || UNSUPPORTED.has(node.localName))
      throw unavailable;
    if (!definition && NON_PAINT.has(node.localName)) return null;
    const css = getComputedStyle(node);
    if (css.animationName !== 'none') throw unavailable;
    if (!definition && (css.display === 'none' || (!root && Number(css.opacity) === 0)))
      return null;
    const attributes = [...node.attributes]
      .filter(
        ({ name }) =>
          !/^(?:id|class|style|role|tabindex|aria-.*|data-.*)$/.test(name) &&
          !(root && (name === 'transform' || name === 'opacity')) &&
          !(COMPUTED_ATTRIBUTES.has(name) && css.getPropertyValue(name) !== ''),
      )
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(({ name, value }) => [
        name,
        name === 'href' || name === 'xlink:href' ? reference(value) : normalize(value),
      ]);
    const styles = PAINT.map((name) => normalize(css.getPropertyValue(name)));
    if (!root) styles.push(css.opacity, css.transform, css.transformOrigin);
    const children = [...node.childNodes].flatMap((child) => {
      if (child instanceof Element) {
        const result = visit(child, false, definition);
        return result === null ? [] : [result];
      }
      return child.nodeType === Node.TEXT_NODE &&
        (child.textContent?.trim() || ['text', 'tspan', 'textPath'].includes(node.localName))
        ? [['text', child.textContent]]
        : [];
    });
    return [node.localName, attributes, styles, children];
  };
  try {
    return JSON.stringify(visit(element, true));
  } catch (error) {
    if (error === unavailable || error instanceof TypeError || error instanceof URIError) return;
    throw error;
  }
}
