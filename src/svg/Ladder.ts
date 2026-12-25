// Show successive estimates as a power-of-two zoom changes the visible interval.
import { BasePrimitive } from '../core/primitive.js';
import type { Surface } from '../core/types.js';
import { svgEl } from '../core/dom.js';

export interface LadderCfg {
  x: number;
  y: number;
  w: number;
  value: number;
}
export interface LadderState {
  k: number;
  est: number;
  kLo: number;
  kHi: number; // coarse binary-search bracket (exponent axis)
  bits: number; // resolved mantissa bits (drives the binary readout)
  showExp: number; // 0..1 exponent axis opacity
  showEst: number; // 0..1 est / residual readout opacity
}

const STRIP_H = 56,
  EXP_DY = -84;

export class Ladder extends BasePrimitive<LadderCfg, LadderState> {
  readonly surface: Surface = 'svg';
  private g!: SVGGElement;
  private strip!: SVGRectElement;
  private edge!: SVGLineElement;
  private dot!: SVGCircleElement;
  private clampR!: SVGGElement;
  private clampL!: SVGGElement;
  private resid!: SVGRectElement;
  private expG!: SVGGElement;
  private expBr!: SVGRectElement;
  private expMk!: SVGLineElement;
  private estBar!: SVGRectElement;
  private resBar!: SVGRectElement;
  private erG!: SVGGElement;
  private chip!: SVGTextElement;
  private kT!: SVGTextElement;
  private bin!: SVGTextElement;
  private X = 1.5;
  private maxBits = 20;

  protected initial(): LadderState {
    return { k: 0, est: 0, kLo: 0, kHi: 15, bits: 0, showExp: 0, showEst: 0 };
  }

  private c0(): number {
    return this.cfg.w / 2;
  }
  private dev(v: number): number {
    const s = this.state;
    return this.c0() + Math.pow(2, s.k) * (v - s.est);
  }
  private bitAt(i: number): number {
    return Math.floor((this.X - 1) * Math.pow(2, i + 1)) & 1;
  }

  protected build(): void {
    const c = this.cfg;
    this.X = c.value;
    this.g = svgEl('g', { transform: `translate(${c.x},${c.y})` });
    // canvas strip = the microscope's field of view
    this.strip = svgEl('rect', {
      class: 'ld-strip',
      x: 0,
      y: 0,
      width: c.w,
      height: STRIP_H,
      rx: 0,
    });
    this.g.appendChild(this.strip);
    for (let i = 1; i < 16; i++) {
      const gx = (c.w / 16) * i;
      this.g.appendChild(
        svgEl('line', { class: 'ld-grid', x1: gx, y1: 1, x2: gx, y2: STRIP_H - 1 }),
      );
    }
    this.g.appendChild(
      svgEl('line', { class: 'ld-center', x1: c.w / 2, y1: -6, x2: c.w / 2, y2: STRIP_H + 6 }),
    );
    const e0 = svgEl('text', { class: 'ld-edge', x: 4, y: STRIP_H + 20 });
    e0.textContent = '0';
    const e1 = svgEl('text', {
      class: 'ld-edge',
      x: c.w - 4,
      y: STRIP_H + 20,
      'text-anchor': 'end',
    });
    e1.textContent = String(c.w);
    this.g.append(e0, e1);
    this.resid = svgEl('rect', {
      class: 'ld-resid',
      x: c.w / 2,
      y: STRIP_H / 2 - 3,
      width: 0,
      height: 6,
      opacity: 0,
    });
    this.g.appendChild(this.resid);
    this.edge = svgEl('line', {
      class: 'ld-line',
      x1: c.w / 2,
      y1: 2,
      x2: c.w / 2,
      y2: STRIP_H - 2,
    });
    this.dot = svgEl('circle', { class: 'ld-dot', cx: c.w / 2, cy: STRIP_H / 2, r: 5 });
    this.g.append(this.edge, this.dot);
    this.clampR = this.clampArrow(c.w - 2, 1);
    this.clampL = this.clampArrow(2, -1);
    this.g.append(this.clampR, this.clampL);
    // a status chip above the strip (off screen / no movement)
    this.chip = svgEl('text', {
      class: 'ld-chip',
      x: c.w / 2,
      y: -14,
      'text-anchor': 'middle',
      opacity: 0,
    });
    this.g.appendChild(this.chip);
    // exponent axis (coarse binary search)
    this.expG = svgEl('g', { opacity: 0 });
    this.expG.appendChild(
      svgEl('line', { class: 'ld-exp-axis', x1: 0, y1: EXP_DY, x2: c.w, y2: EXP_DY }),
    );
    const el = svgEl('text', { class: 'ld-exp-label', x: 0, y: EXP_DY - 12 });
    el.textContent = 'exponent  k';
    this.expG.appendChild(el);
    this.expBr = svgEl('rect', {
      class: 'ld-exp-br',
      x: 0,
      y: EXP_DY - 8,
      width: c.w,
      height: 16,
      rx: 0,
    });
    this.expMk = svgEl('line', {
      class: 'ld-exp-mk',
      x1: 0,
      y1: EXP_DY - 12,
      x2: 0,
      y2: EXP_DY + 12,
    });
    this.expG.append(this.expBr, this.expMk);
    this.g.appendChild(this.expG);
    // est | residual bar (known grows, leftover shrinks)
    this.erG = svgEl('g', { opacity: 0 });
    const eby = STRIP_H + 34;
    this.erG.appendChild(
      svgEl('rect', { class: 'ld-erframe', x: 0, y: eby, width: c.w, height: 12, rx: 0 }),
    );
    this.estBar = svgEl('rect', { class: 'ld-est', x: 0, y: eby, width: 0, height: 12 });
    this.resBar = svgEl('rect', { class: 'ld-res', x: 0, y: eby, width: c.w, height: 12 });
    const erl = svgEl('text', { class: 'ld-erlabel', x: 0, y: eby + 30 });
    erl.textContent = 'known';
    const err = svgEl('text', {
      class: 'ld-erlabel dim',
      x: c.w,
      y: eby + 30,
      'text-anchor': 'end',
    });
    err.textContent = 'leftover';
    this.erG.append(this.resBar, this.estBar, erl, err);
    this.g.appendChild(this.erG);
    // Sx readout + the big binary readout (the digits)
    this.kT = svgEl('text', { class: 'ld-read k', x: 0, y: STRIP_H + 96 });
    this.bin = svgEl('text', {
      class: 'ld-bin',
      x: c.w / 2,
      y: STRIP_H + 132,
      'text-anchor': 'middle',
    });
    this.g.append(this.kT, this.bin);
    this.ctx.svg.appendChild(this.g);
  }

  private clampArrow(x: number, dir: number): SVGGElement {
    const g = svgEl('g', {
      class: 'ld-clamp',
      opacity: 0,
      transform: `translate(${x},${STRIP_H / 2})`,
    });
    g.appendChild(svgEl('path', { d: `M0,0 L${-dir * 14},-8 L${-dir * 14},8 z` }));
    return g;
  }

  protected render(): void {
    const s = this.state,
      w = this.cfg.w;
    const xdev = this.dev(this.X);
    const off = xdev > w,
      stuck = s.showExp > 0 && Math.abs(xdev - w / 2) < 8 && s.k < 5;
    const inside = xdev >= 0 && xdev <= w;
    const cx = Math.max(0, Math.min(w, xdev));
    this.edge.setAttribute('x1', String(cx));
    this.edge.setAttribute('x2', String(cx));
    this.dot.setAttribute('cx', String(cx));
    this.edge.style.opacity = inside ? '1' : '0.3';
    this.dot.style.opacity = inside ? '1' : '0';
    this.clampR.setAttribute('opacity', xdev > w ? '1' : '0');
    this.clampL.setAttribute('opacity', xdev < 0 ? '1' : '0');
    // clamp feedback: strip flashes on overflow; chip names the failure
    this.strip.setAttribute('class', off ? 'ld-strip off' : 'ld-strip');
    if (off) {
      this.chip.setAttribute('opacity', '1');
      this.chip.setAttribute('class', 'ld-chip off');
      this.chip.textContent = 'off screen';
    } else if (stuck) {
      this.chip.setAttribute('opacity', '1');
      this.chip.setAttribute('class', 'ld-chip');
      this.chip.textContent = 'no movement';
    } else this.chip.setAttribute('opacity', '0');
    // residual span on the strip (centre -> edge)
    const c0 = w / 2;
    this.resid.setAttribute('x', String(Math.min(c0, cx)));
    this.resid.setAttribute('width', String(Math.abs(cx - c0)));
    this.resid.setAttribute('opacity', String(s.showEst * (inside ? 1 : 0)));
    // exponent axis
    this.expG.setAttribute('opacity', String(s.showExp));
    const kx = (v: number) => (v / 15) * w;
    this.expBr.setAttribute('x', String(kx(s.kLo)));
    this.expBr.setAttribute('width', String(Math.max(0, kx(s.kHi) - kx(s.kLo))));
    this.expMk.setAttribute('x1', String(kx(s.k)));
    this.expMk.setAttribute('x2', String(kx(s.k)));
    // est | residual bar
    this.erG.setAttribute('opacity', String(s.showEst));
    const known = Math.max(0, Math.min(1, s.bits / this.maxBits));
    this.estBar.setAttribute('width', String(known * w));
    this.resBar.setAttribute('x', String(known * w));
    this.resBar.setAttribute('width', String((1 - known) * w));
    // Sx readout + binary digits
    this.kT.style.opacity = String(s.showExp || s.showEst);
    this.kT.textContent = `Sx = 2^${s.k.toFixed(0)}`;
    const nb = Math.round(s.bits);
    let digits = '';
    for (let i = 0; i < nb && i < this.maxBits; i++) digits += this.bitAt(i);
    const dots = '·'.repeat(Math.max(0, this.maxBits - nb));
    this.bin.style.opacity = String(s.showEst);
    this.bin.innerHTML = `1.${digits}<tspan class="ld-q">${dots}</tspan>`;
  }

  override destroy(): void {
    super.destroy();
    this.g?.remove();
  }
}
