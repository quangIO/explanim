import { svgEl } from '../core/dom.js';
import type { SvgAttributes } from './diagram.js';

export type CodePart = string | { text: string; color?: string; key?: string };

/** A source line with retained token handles for highlighting and connectors. */
export function createCodeLine(
  parent: SVGElement,
  x: number,
  y: number,
  parts: readonly CodePart[],
  attributes: SvgAttributes = {},
) {
  const element = svgEl('text', { ...attributes, x, y });
  const tokens = new Map<string, SVGTSpanElement>();
  for (const part of parts) {
    const token = typeof part === 'string' ? { text: part } : part;
    if (token.key && tokens.has(token.key)) throw new Error(`Duplicate code token: ${token.key}`);
    const span = svgEl('tspan', token.color ? { fill: token.color } : {});
    span.textContent = token.text;
    element.append(span);
    if (token.key) tokens.set(token.key, span);
  }
  parent.append(element);
  return { element, tokens };
}
