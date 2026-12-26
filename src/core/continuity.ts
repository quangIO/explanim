export interface ContinuityConnector {
  /** Coordinates in the carried SVG path's own space. Anchor keys identify
   * matching rectangle outlines so endpoints stay on their moving borders. */
  from: { x: number; y: number; anchor?: string };
  to: { x: number; y: number; anchor?: string };
  headLength?: number;
  headAngle?: number;
}

export interface ContinuityOptions {
  /** Copy from another anchor while keeping this destination's own identity. */
  source?: string;
  /** Delay in seconds; scene handoffs support 0..1 seconds. */
  delay?: number;
  /** Assert unchanged graphic paint: move and uniformly scale one copy
   * without child fades. Both ends must opt in; aspect ratio and text must
   * match. Keep changing annotations outside the retained subtree. */
  retain?: boolean;
  /** An explicit straight, open-headed arrow; redraw geometry, never squash. */
  connector?: ContinuityConnector;
  /** Resample and smoothly morph SVG geometry across scenes without stretching strokes. */
  morph?: boolean;
  /** Fly the camera through this rectangle. What it surrounds grows until it fills the rectangle
   * with the same key in the next scene, or shrinks back on the way out. Set it on both. */
  zoom?: boolean;
}

/** Mark an intentional identity across scenes. Never infer identity from text. */
export function carry<T extends Element>(
  element: T,
  key: string,
  options: ContinuityOptions = {},
): T {
  if (!key.trim()) throw new Error('Continuity needs a nonempty identity');
  if (
    options.delay !== undefined &&
    (!Number.isFinite(options.delay) || options.delay < 0 || options.delay > 1)
  ) {
    throw new Error('Continuity delay must be between 0 and 1 second');
  }
  if (options.connector) {
    const { from, to, headLength = 9, headAngle = 0.5 } = options.connector;
    if (
      element.namespaceURI !== 'http://www.w3.org/2000/svg' ||
      element.localName !== 'path' ||
      ![from.x, from.y, to.x, to.y, headLength, headAngle].every(Number.isFinite) ||
      headLength <= 0 ||
      headAngle <= 0 ||
      headAngle >= Math.PI / 2 ||
      [from.anchor, to.anchor].some((key) => key !== undefined && !key.trim())
    ) {
      throw new Error('Connector continuity needs a path, finite endpoints and a valid open head');
    }
  }
  element.setAttribute('data-continuity', key);
  if (options.source !== undefined) element.setAttribute('data-continuity-source', options.source);
  else element.removeAttribute('data-continuity-source');
  if (options.delay !== undefined)
    element.setAttribute('data-continuity-delay', String(options.delay));
  else element.removeAttribute('data-continuity-delay');
  if (options.retain) element.setAttribute('data-continuity-retain', 'true');
  else element.removeAttribute('data-continuity-retain');
  if (options.connector)
    element.setAttribute('data-continuity-connector', JSON.stringify(options.connector));
  else element.removeAttribute('data-continuity-connector');
  if (options.morph) element.setAttribute('data-continuity-morph', 'true');
  else element.removeAttribute('data-continuity-morph');
  if (options.zoom) element.setAttribute('data-continuity-zoom', 'true');
  else element.removeAttribute('data-continuity-zoom');
  return element;
}
