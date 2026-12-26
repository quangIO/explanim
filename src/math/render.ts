import { bindContent } from '../core/bindings.js';
import { typeset } from './tex.js';

/** Return locally typeset SVG for an authored TeX expression. */
export function math(tex: string): string {
  return typeset(tex);
}

const bindings = new WeakMap<HTMLElement, ReturnType<typeof bindMath>>();
export function bindMath(host: HTMLElement): { update(tex: string): void } {
  const existing = bindings.get(host);
  if (existing) return existing;
  const binding = bindContent(host, math, 'html');
  bindings.set(host, binding);
  return binding;
}
export function setMath(host: HTMLElement, tex: string): void {
  if (!host.classList.contains('typeset-math')) host.classList.add('typeset-math');
  bindMath(host).update(tex);
}

/** Notation that reads better as a character than as the name of its macro. */
const SYMBOLS: Record<string, string> = {
  Delta: 'Δ',
  delta: 'δ',
  pm: '±',
  times: '×',
  cdot: '·',
  approx: '≈',
  ne: '≠',
  le: '≤',
  ge: '≥',
  to: '→',
  rightarrow: '→',
  leftarrow: '←',
};
const WRAPPERS = new Set(['text', 'mathrm', 'mathbf', 'mathit', 'operatorname']);

/** One readable line of inline TeX. An unknown macro keeps its name, never its backslash. */
export function texToPlain(tex: string): string {
  return tex
    .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, '$1/$2')
    .replace(/\\sqrt\{([^{}]*)\}/g, '√$1')
    .replace(/\\([a-z]+)/gi, (_, name: string) =>
      WRAPPERS.has(name) ? '' : (SYMBOLS[name] ?? name),
    )
    .replace(/\\[,;:! ]/g, ' ')
    .replace(/[\\{}]/g, '')
    .replace(/([Δδ±]) (?=\w)/g, '$1')
    .replace(/(^|[\s(=+])-(?=\d)/g, '$1−')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Split prose at its `$` delimiters. Every second piece is TeX. `\\$` is a literal dollar sign. */
export function mathPieces(content: string): string[] {
  const pieces = content.split(/(?<!\\)\$/);
  if (pieces.length % 2 === 0) throw new Error(`Unclosed $ in: ${content}`);
  return pieces.map((piece, i) => (i % 2 ? piece : piece.replaceAll('\\$', '$')));
}

const escapeText = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/** A caption with inline `$...$` math. The rest is literal text; put a backslash before a dollar
 * sign to print it. Subtitles use `plain`, or a reading of the TeX when you leave it out. */
export function richCaption(caption: string, plain?: string): { html: string; plain: string } {
  const pieces = mathPieces(caption);
  return {
    html: pieces
      .map((piece, i) =>
        i % 2 ? `<span class="typeset-math">${math(piece)}</span>` : escapeText(piece),
      )
      .join(''),
    plain: plain ?? pieces.map((piece, i) => (i % 2 ? texToPlain(piece) : piece)).join(''),
  };
}
