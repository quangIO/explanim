export interface OverlayOptions {
  mount: HTMLElement;
  x: number;
  y: number;
  width?: number;
  className?: string;
  /** Authored markup only. Use text for untrusted or literal content. */
  html?: string;
  text?: string;
}

/** Positioned content in its parent's view units; no theme or slide geometry. */
export function createOverlay({ mount, x, y, width, className = '', html, text }: OverlayOptions) {
  if (html !== undefined && text !== undefined)
    throw new Error('Choose overlay text or html, not both');
  const element = document.createElement('div');
  element.className = className;
  Object.assign(element.style, { position: 'absolute', left: `${x}px`, top: `${y}px` });
  if (width !== undefined) element.style.width = `${width}px`;
  if (text !== undefined) element.textContent = text;
  else if (html !== undefined) element.innerHTML = html;
  mount.append(element);
  return element;
}
