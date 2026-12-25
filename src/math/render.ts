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
