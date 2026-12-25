import { visualClone, localizeIds } from '../visualSnapshot.js';
import { svgPaintSignature } from './svgPaint.js';
import { captureConnector, type ConnectorSnapshot } from './connectorContinuity.js';

/** Only explicitly linked objects participate in a handoff. */
export const ANCHOR = '[data-continuity]';
export const SVG_NS = 'http://www.w3.org/2000/svg';

export type Visual = HTMLElement | SVGElement;
export type Box = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>;

interface LayerSnapshot {
  element: HTMLDivElement;
  source: Element;
}
export interface AnchorSnapshot {
  box: Box;
  element: HTMLDivElement;
  key: string;
  textOnly: boolean;
  typesetMath: boolean;
  retain: boolean;
  text: string;
  delay: number;
  sourceKey?: string;
  rectangle?: Record<string, string | number>;
  connector?: ConnectorSnapshot;
  labels: LabelSnapshot[];
  opacity: number;
  textPaint: string;
  graphicPaint?: string;
  textMatrix?: number[];
}
export interface LabelSnapshot {
  index: number;
  box: Box;
  signature: string;
  element: HTMLDivElement;
}
export interface SceneSnapshot {
  readonly layers: LayerSnapshot[];
  readonly anchors: Map<string, AnchorSnapshot>;
}
export function boxOf(element: Element): Box {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { left, top, width, height };
}

/** Axis-aligned rectangles can change geometry without stretching their stroke
 * or compositing two slightly different borders over one another. */
function rectanglePaint(element: Element, layer: Element): AnchorSnapshot['rectangle'] {
  if (!(element instanceof SVGRectElement)) return;
  const matrix = element.getScreenCTM();
  const css = getComputedStyle(element);
  if (
    !matrix ||
    Math.abs(matrix.b) > 0.001 ||
    Math.abs(matrix.c) > 0.001 ||
    css.fill.includes('url(') ||
    css.stroke.includes('url(') ||
    css.strokeDasharray !== 'none'
  )
    return;
  let opacity = 1;
  for (let node: Element | null = element; node; node = node.parentElement) {
    opacity *= Number(getComputedStyle(node).opacity);
    if (node === layer) break;
  }
  return {
    fill: css.fill,
    stroke: css.stroke,
    opacity,
    'fill-opacity': css.fillOpacity,
    'stroke-opacity': css.strokeOpacity,
    'stroke-width': parseFloat(css.strokeWidth) * Math.sqrt(Math.abs(matrix.a * matrix.d)),
    rx: element.rx.baseVal.value * Math.abs(matrix.a),
    ry: element.ry.baseVal.value * Math.abs(matrix.d),
  };
}

function visible(element: Element, layer: Element): boolean {
  const box = element.getBoundingClientRect();
  if (box.width < 1 || box.height < 1) return false;
  // Visibility is inherited but descendants may explicitly override it.
  if (getComputedStyle(element).visibility !== 'visible') return false;
  for (let cursor: Element | null = element; cursor; cursor = cursor.parentElement) {
    const style = getComputedStyle(cursor);
    if (style.display === 'none' || Number(style.opacity) < 0.025) return false;
    if (cursor === layer) break;
  }
  return true;
}

function effectiveOpacity(element: Element, layer: Element): number {
  let opacity = 1;
  for (let node: Element | null = element; node; node = node.parentElement) {
    opacity *= Number(getComputedStyle(node).opacity);
    if (node === layer) break;
  }
  return opacity;
}

function textPaint(element: Element): string {
  return JSON.stringify(
    [element, ...element.querySelectorAll('*')].map((node, index) => {
      const css = getComputedStyle(node);
      return [
        index ? node.tagName : 'ink',
        css.fontFamily,
        css.fontSize,
        css.fontWeight,
        css.fontStyle,
        css.fontStretch,
        css.fontVariant,
        css.fontFeatureSettings,
        css.fontKerning,
        css.textTransform,
        css.letterSpacing,
        css.wordSpacing,
        css.fill,
        css.fillOpacity,
        css.stroke,
        css.strokeOpacity,
        css.strokeWidth,
        css.color,
        css.visibility,
        css.filter,
        index ? css.opacity : null,
        index
          ? ['x', 'y', 'dx', 'dy', 'transform', 'rotate', 'textLength', 'lengthAdjust'].map(
              (name) => node.getAttribute(name),
            )
          : null,
      ];
    }),
  );
}

/** Preserve ancestors so inherited SVG transforms and CSS selectors still work. */
function isolate(layer: Element, target: Element): Element {
  if (layer === target) return visualClone(layer);
  if (layer instanceof HTMLElement) {
    // Preserve inline flow: dropping preceding address spans would move the
    // measured word to its parent's left edge. Invisible siblings keep layout.
    // Absolute slide panels have independent layout. Retain the entire panel
    // containing the anchor (including its inline siblings), but do not clone
    // every unrelated equation and hidden beat once per carried word.
    let panel = target;
    while (panel.parentElement && panel.parentElement !== layer) panel = panel.parentElement;
    const isolatedPanel =
      panel.parentElement === layer &&
      panel instanceof HTMLElement &&
      ['absolute', 'fixed'].includes(getComputedStyle(panel).position);
    const source = isolatedPanel ? panel : layer;
    const subtree = visualClone(source);
    const clone = isolatedPanel ? (layer.cloneNode(false) as Element) : subtree;
    if (isolatedPanel) clone.append(subtree);
    const originals = [source, ...source.querySelectorAll('*')];
    const copies = [subtree, ...subtree.querySelectorAll('*')];
    originals.forEach((original, i) => {
      const copy = copies[i] as Visual;
      if (!copy.style) return;
      copy.style.visibility =
        original === target || target.contains(original)
          ? getComputedStyle(original).visibility
          : 'hidden';
    });
    return clone;
  }
  let branch = visualClone(target);
  for (
    let parent = target.parentElement;
    parent && parent !== layer;
    parent = parent.parentElement
  ) {
    const shell = parent.cloneNode(false) as Element;
    shell.append(branch);
    branch = shell;
  }
  const root = layer.cloneNode(false) as Element;
  // Scene markers are normally in top-level defs; copying all defs also covers
  // a definition kept within a primitive whose sibling is the matched object.
  for (const defs of layer.querySelectorAll('defs')) {
    if (!target.contains(defs) && !defs.parentElement?.closest('defs'))
      root.append(visualClone(defs));
  }
  root.append(branch);
  return root;
}

/** Convert a layer-local tree into a screen-space visual without changing it. */
export function screenCopy(
  layer: Visual,
  content: Element,
  box: Box,
  layerBox: Box,
): HTMLDivElement {
  const wrapper = document.createElement('div');
  wrapper.style.cssText = `position:absolute;left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px;pointer-events:none;transform-origin:0 0;`;
  const child = content as Visual;
  const style = getComputedStyle(layer);
  const width = parseFloat(style.width) || layerBox.width;
  const height = parseFloat(style.height) || layerBox.height;
  // The original layer is centered and fitted by CSS. Replace only that outer
  // transform; inner groups retain their exact camera/diagram transforms.
  Object.assign(child.style, {
    position: 'absolute',
    left: `${layerBox.left - box.left}px`,
    top: `${layerBox.top - box.top}px`,
    width: `${width}px`,
    height: `${height}px`,
    margin: '0',
    transform: `scale(${layerBox.width / width}, ${layerBox.height / height})`,
    transformOrigin: '0 0',
    pointerEvents: 'none',
  });
  localizeIds(content);
  wrapper.append(content);
  return wrapper;
}

function onlyText(element: Element): boolean {
  if (element.namespaceURI === SVG_NS) {
    const shapes = 'path,rect,circle,ellipse,line,polyline,polygon,image,use,foreignObject';
    return !element.matches(shapes) && !element.querySelector(shapes);
  }
  return (
    !element.querySelector('svg,canvas,img,video') &&
    [...element.querySelectorAll('*')].every((node) =>
      /^(SPAN|B|STRONG|EM|I|BR|SMALL|SUP|SUB)$/.test(node.tagName),
    )
  );
}

const LABEL = 'text, [data-continuity-label]';
export function labelsIn(element: Element): Element[] {
  // An authored label may contain text itself. Carry it only once.
  return [...element.querySelectorAll(LABEL)].filter((node) => {
    const parentLabel = node.parentElement?.closest(LABEL);
    return !parentLabel || !element.contains(parentLabel);
  });
}

/** Match ink only within an explicitly matched object. Equal words alone are
 * not identity: placement, glyph paint, transforms and effective visibility
 * must agree too. Capture these before the live scene is hidden/removed. */
function labelSnapshots(layer: Visual, target: Element, layerBox: Box): LabelSnapshot[] {
  return labelsIn(target).flatMap((label, index) => {
    if (!(label instanceof SVGTextElement) || !label.textContent?.trim() || !visible(label, layer))
      return [];
    let opacity = 1;
    for (let node: Element | null = label; node; node = node.parentElement) {
      opacity *= Number(getComputedStyle(node).opacity);
      if (node === layer) break;
    }
    const paint = [label, ...label.querySelectorAll('*')].map((node) => {
      const css = getComputedStyle(node);
      return [
        node.textContent,
        css.fontFamily,
        css.fontSize,
        css.fontWeight,
        css.fontStyle,
        css.fontStretch,
        css.letterSpacing,
        css.wordSpacing,
        css.textAnchor,
        css.fill,
        css.fillOpacity,
        css.stroke,
        css.strokeOpacity,
        css.strokeWidth,
        css.opacity,
        css.visibility,
        css.display,
        css.filter,
        node.getAttribute('x'),
        node.getAttribute('y'),
        node.getAttribute('dx'),
        node.getAttribute('dy'),
      ];
    });
    const matrix = label.getScreenCTM();
    const signature = JSON.stringify([
      opacity,
      paint,
      matrix && [matrix.a, matrix.b, matrix.c, matrix.d],
    ]);
    const box = boxOf(label);
    return [
      { index, box, signature, element: screenCopy(layer, isolate(layer, label), box, layerBox) },
    ];
  });
}

/** Capture before scene teardown; the returned copies are detached from the DOM. */
export function captureScene(
  svg: SVGSVGElement,
  dom: HTMLElement,
  captureAnchors = true,
): SceneSnapshot {
  const layers: LayerSnapshot[] = [];
  const anchors = new Map<string, AnchorSnapshot>();
  for (const layer of [svg, dom]) {
    const layerBox = boxOf(layer);
    layers.push({
      element: screenCopy(layer, visualClone(layer), layerBox, layerBox),
      source: layer,
    });
    if (!captureAnchors) continue;
    for (const target of layer.querySelectorAll<Visual>(ANCHOR)) {
      const key = target.dataset.continuity;
      if (!key || anchors.has(key) || !visible(target, layer)) continue;
      // Matching both an object and its child would paint the child twice.
      if (target.parentElement?.closest(ANCHOR)) continue;
      const box = boxOf(target);
      const matrix = target instanceof SVGGraphicsElement ? target.getScreenCTM() : null;
      const textOnly = onlyText(target);
      const rectangle = rectanglePaint(target, layer);
      anchors.set(key, {
        key,
        box,
        textOnly,
        typesetMath:
          target.matches('svg[data-math-font], [data-retained-math]') ||
          (target.matches('[data-math-key]') && !!target.closest('svg[data-math-font]')),
        retain: target.dataset.continuityRetain === 'true',
        text: target.textContent?.trim() ?? '',
        delay: Math.max(0, Math.min(1, Number(target.dataset.continuityDelay) || 0)),
        sourceKey: target.dataset.continuitySource,
        rectangle,
        connector: captureConnector(target, layer),
        labels: labelSnapshots(layer, target, layerBox),
        opacity: effectiveOpacity(target, layer),
        textPaint: textPaint(target),
        graphicPaint: textOnly || rectangle ? undefined : svgPaintSignature(target),
        textMatrix: matrix ? [matrix.a, matrix.b, matrix.c, matrix.d] : undefined,
        element: screenCopy(layer, isolate(layer, target), box, layerBox),
      });
    }
  }
  return { layers, anchors };
}
