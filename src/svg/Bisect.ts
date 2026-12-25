// Reveal successive binary digits by bisecting the interval from 1 to 2.
import { definitionId } from './definitions.js';
import { BasePrimitive } from '../core/primitive.js';
import type { Surface } from '../core/types.js';
import { svgEl } from '../core/dom.js';

export interface BisectCfg {
  x: number;
  y: number;
  w: number;
  value: number;
  maxBits?: number;
}
export interface BisectState {
  n: number;
  showNextHalf: number;
}

const BAR_H = 56;

export class Bisect extends BasePrimitive<BisectCfg, BisectState> {
  readonly surface: Surface = 'svg';
  private g!: SVGGElement;
  private clip!: SVGGElement;
  private ticks!: SVGGElement;
  private half!: SVGRectElement;
  private mid!: SVGLineElement;
  private xdot!: SVGGElement;
  private bin!: SVGTextElement;
  private X = 1.5;
  private maxBits = 12;

  protected initial(): BisectState {
    return { n: 0, showNextHalf: 0 };
  }

  private intervalAt(L: number): [number, number] {
    let lo = 1,
      hi = 2;
    for (let i = 0; i < L; i++) {
      const m = (lo + hi) / 2;
      if (this.X >= m) lo = m;
      else hi = m;
    }
    return [lo, hi];
  }
  private bitAt(L: number): number {
    const [lo, hi] = this.intervalAt(L);
    return this.X >= (lo + hi) / 2 ? 1 : 0;
  }

  protected build(): void {
    const c = this.cfg;
    this.X = Math.fround(c.value);
    this.maxBits = c.maxBits ?? 12;
    this.g = svgEl('g', { transform: `translate(${c.x},${c.y})` });
    // clip everything on the bar to the screen width so panned ticks vanish at the edge
    const cid = definitionId('bisect');
    const defs = svgEl('defs');
    const cp = svgEl('clipPath', { id: cid });
    cp.appendChild(svgEl('rect', { x: -1, y: -20, width: c.w + 2, height: BAR_H + 40 }));
    defs.appendChild(cp);
    this.g.appendChild(defs);
    this.g.appendChild(
      svgEl('rect', { class: 'bs-bar', x: 0, y: 0, width: c.w, height: BAR_H, rx: 0 }),
    );
    // faint fixed screen-columns, so the empty bar reads as a screen the number pans across
    for (let i = 1; i < 8; i++) {
      const gx = (c.w / 8) * i;
      this.g.appendChild(svgEl('line', { class: 'bs-grid', x1: gx, y1: 2, x2: gx, y2: BAR_H - 2 }));
    }
    this.clip = svgEl('g', { 'clip-path': `url(#${cid})` });
    this.half = svgEl('rect', {
      class: 'bs-half',
      x: 0,
      y: 0,
      width: 0,
      height: BAR_H,
      opacity: 0,
    });
    this.ticks = svgEl('g');
    this.mid = svgEl('line', { class: 'bs-mid', x1: c.w / 2, y1: -8, x2: c.w / 2, y2: BAR_H + 8 });
    this.clip.append(this.half, this.ticks, this.mid);
    this.xdot = svgEl('g', { class: 'bs-x' });
    this.xdot.appendChild(svgEl('line', { x1: c.w / 2, y1: -16, x2: c.w / 2, y2: BAR_H + 16 }));
    this.xdot.appendChild(svgEl('circle', { cx: c.w / 2, cy: BAR_H / 2, r: 5 }));
    const xl = svgEl('text', { class: 'bs-xlabel', x: c.w / 2, y: -22, 'text-anchor': 'middle' });
    xl.textContent = 'X';
    this.xdot.appendChild(xl);
    this.bin = svgEl('text', {
      class: 'bs-bin',
      x: c.w / 2,
      y: BAR_H + 96,
      'text-anchor': 'middle',
    });
    this.g.append(this.clip, this.xdot, this.bin);
    this.ctx.svg.appendChild(this.g);
  }

  protected render(): void {
    const s = this.state,
      w = this.cfg.w;
    const L = Math.floor(s.n + 1e-9),
      f = s.n - L;
    const [lo0, hi0] = this.intervalAt(L);
    const [lo1, hi1] = this.intervalAt(Math.min(L + 1, this.maxBits));
    const lo = lo0 + (lo1 - lo0) * f,
      hi = hi0 + (hi1 - hi0) * f;
    const scale = w / (hi - lo); // interval width -> screen width
    const px = (v: number) => w / 2 + (v - this.X) * scale; // camera centred on X

    // dyadic boundary ticks at the current + next finer level, flowing outward
    this.ticks.replaceChildren();
    const drawLevel = (d: number, op: number) => {
      const step = Math.pow(2, -d);
      const first = Math.ceil((this.X - w / 2 / scale - 1) / step) * step + 1;
      for (let v = first; px(v) <= w + 1; v += step) {
        const x = px(v);
        if (x < -1) continue;
        const t = svgEl('line', {
          class: 'bs-tick',
          x1: x,
          y1: 6,
          x2: x,
          y2: BAR_H - 6,
          opacity: op,
        });
        this.ticks.appendChild(t);
      }
    };
    drawLevel(L, 0.5);
    if (L + 1 <= this.maxBits) drawLevel(L + 1, 0.5 * f);

    // current decision boundary (midpoint) and the half X falls in
    const mid = (lo + hi) / 2,
      mpx = px(mid);
    this.mid.setAttribute('x1', String(mpx));
    this.mid.setAttribute('x2', String(mpx));
    const nextBit = this.bitAt(L);
    const hx = nextBit === 1 ? mpx : 0,
      hw = nextBit === 1 ? w - mpx : mpx;
    this.half.setAttribute('x', String(hx));
    this.half.setAttribute('width', String(Math.max(0, hw)));
    this.half.setAttribute('opacity', String(s.showNextHalf * (1 - f)));

    // binary readout: 1. b1 b2 ... with the newest bit highlighted, rest dotted
    let bits = '';
    for (let i = 0; i < L; i++) bits += String(this.bitAt(i));
    const nextChar = f > 0.05 && L < this.maxBits ? `<tspan class="bs-cur">${nextBit}</tspan>` : '';
    const shown = L + (nextChar ? 1 : 0);
    this.bin.innerHTML = `1.${bits}${nextChar}<tspan class="bs-q">${'·'.repeat(Math.max(0, this.maxBits - shown))}</tspan>`;
  }

  override destroy(): void {
    super.destroy();
    this.g?.remove();
  }
}
