import { sideMid } from '../core/geom.js';
import type { Pt, Side } from '../core/geom.js';

export type Anchor = (space: SVGGraphicsElement) => Pt;

/** Resolve against live SVG geometry, including ancestor transforms. The
 * caller supplies the connector's coordinate space; no screen-pixel mixing.
 */
export function rectAnchor(
  rect: SVGRectElement,
  side: Exclude<Side, 'auto'>,
  offset = 0.5,
): Anchor {
  if (!Number.isFinite(offset) || offset < 0 || offset > 1)
    throw new Error('Anchor offset must be in [0, 1]');
  return (space) => {
    const source = rect.getScreenCTM(),
      target = space.getScreenCTM();
    if (
      !rect.isConnected ||
      !space.isConnected ||
      !source ||
      !target ||
      target.a * target.d === target.b * target.c
    ) {
      throw new Error('Anchors need mounted, invertible SVG coordinate spaces');
    }
    const point = sideMid(
      {
        x: rect.x.baseVal.value,
        y: rect.y.baseVal.value,
        w: rect.width.baseVal.value,
        h: rect.height.baseVal.value,
      },
      side,
      offset,
    );
    const local = new DOMPoint(point.x, point.y).matrixTransform(target.inverse().multiply(source));
    return { x: local.x, y: local.y };
  };
}
