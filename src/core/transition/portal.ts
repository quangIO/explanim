import { visualClone } from '../visualSnapshot.js';
import { boxOf, screenCopy, type SceneSnapshot, type Visual } from './snapshot.js';

export function scenePortal(root: HTMLElement, className: string): HTMLDivElement {
  const portal = document.createElement('div');
  portal.className = className;
  portal.setAttribute('aria-hidden', 'true');
  portal.setAttribute('inert', '');
  portal.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:8;overflow:hidden;';
  const scope = root.closest<HTMLElement>('.explanim') ?? root;
  const css = getComputedStyle(scope);
  portal.style.fontFamily = css.fontFamily;
  portal.style.color = css.color;
  portal.style.fontVariantNumeric = css.fontVariantNumeric;
  clipPortal(portal, root);
  return portal;
}

function clipPortal(portal: HTMLElement, root: HTMLElement): void {
  const box = boxOf(root);
  portal.style.clipPath = `inset(${Math.max(0, box.top)}px ${Math.max(0, innerWidth - box.left - box.width)}px ${Math.max(0, innerHeight - box.top - box.height)}px ${Math.max(0, box.left)}px)`;
}

export function mountPortal(portal: HTMLElement, root: HTMLElement): void {
  // The fullscreen top layer excludes siblings of its element. A body-level
  // portal would disappear while the actual slide layers were hidden.
  const fullscreen = document.fullscreenElement;
  (fullscreen?.contains(root) ? fullscreen : document.body).append(portal);
}

/** A temporary overlay owns the ink until the live stage is ready again. */
export function hideLayers(...layers: Visual[]) {
  const originals = layers.map((layer) => ({
    layer,
    value: layer.style.getPropertyValue('opacity'),
    priority: layer.style.getPropertyPriority('opacity'),
  }));
  for (const layer of layers) layer.style.setProperty('opacity', '0', 'important');
  let hidden = true;
  return () => {
    if (!hidden) return;
    hidden = false;
    for (const { layer, value, priority } of originals) {
      if (value) layer.style.setProperty('opacity', value, priority);
      else layer.style.removeProperty('opacity');
    }
  };
}

/** Keep the last rendered board on screen while async setup replaces live ink.
 * Reveal the rebuilt layers immediately before measuring the next handoff. */
export function holdScene(
  snapshot: SceneSnapshot,
  svg: SVGSVGElement,
  dom: HTMLElement,
  canvas: HTMLCanvasElement,
  root: HTMLElement,
) {
  const portal = scenePortal(root, 'scene-hold');
  const canvasBox = boxOf(canvas);
  portal.append(screenCopy(canvas, visualClone(canvas), canvasBox, canvasBox));
  for (const layer of snapshot.layers) portal.append(layer.element);
  mountPortal(portal, root);
  const relocate = () => {
    mountPortal(portal, root);
    clipPortal(portal, root);
  };
  addEventListener('fullscreenchange', relocate);
  const reveal = hideLayers(canvas, svg, dom);
  return {
    reveal,
    remove() {
      reveal();
      removeEventListener('fullscreenchange', relocate);
      portal.remove();
    },
  };
}
