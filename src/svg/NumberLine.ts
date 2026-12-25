// Project a value window onto a screen strip and track an estimate.
import { BasePrimitive } from '../core/primitive.js';
import type { Surface } from '../core/types.js';
import { svgEl } from '../core/dom.js';

export interface NumberLineCfg {
  x: number;
  y: number;
  w: number; // axis placement + width (px)
  target: number; // the value X we are resolving
  axisLabel?: string;
  screenLabel?: string;
}
export interface NumberLineState {
  lo: number;
  hi: number; // visible value window
  est: number; // current estimate (marker)
  showProjection: number; // 0..1 opacity of the window->screen trapezoid
  showEst: number; // 0..1 opacity of the estimate marker
}

const SCREEN_DY = 150; // vertical gap axis -> screen strip

export class NumberLine extends BasePrimitive<NumberLineCfg, NumberLineState> {
  readonly surface: Surface = 'svg';
  private g!: SVGGElement;
  private axis!: SVGGElement;
  private screen!: SVGGElement;
  private proj!: SVGGElement;
  private targetM!: SVGGElement;
  private estM!: SVGGElement;
  private win!: SVGRectElement;
  private ticks!: SVGGElement;

  protected initial(): NumberLineState {
    return {
      lo: this.cfg.target - 8,
      hi: this.cfg.target + 8,
      est: this.cfg.target,
      showProjection: 1,
      showEst: 0,
    };
  }

  protected build(): void {
    const c = this.cfg;
    this.g = svgEl('g', { transform: `translate(${c.x},${c.y})` });
    // value axis
    this.axis = svgEl('g');
    this.axis.appendChild(svgEl('line', { class: 'nl-axis', x1: 0, y1: 0, x2: c.w, y2: 0 }));
    if (c.axisLabel) {
      const t = svgEl('text', { class: 'nl-axis-label', x: 0, y: -16 });
      t.textContent = c.axisLabel;
      this.axis.appendChild(t);
    }
    this.ticks = svgEl('g');
    this.axis.appendChild(this.ticks);
    this.win = svgEl('rect', { class: 'nl-window', x: 0, y: -12, width: c.w, height: 24, rx: 0 });
    this.axis.appendChild(this.win);
    // screen strip
    this.screen = svgEl('g', { transform: `translate(0,${SCREEN_DY})` });
    this.screen.appendChild(
      svgEl('rect', { class: 'nl-screen', x: 0, y: -14, width: c.w, height: 28, rx: 0 }),
    );
    if (c.screenLabel) {
      const t = svgEl('text', { class: 'nl-axis-label', x: 0, y: 34 });
      t.textContent = c.screenLabel;
      this.screen.appendChild(t);
    }
    // projection trapezoid (window edges -> screen edges)
    this.proj = svgEl('g', { class: 'nl-proj' });
    // markers
    this.targetM = svgEl('g', { class: 'nl-target' });
    this.targetM.appendChild(svgEl('line', { x1: 0, y1: -22, x2: 0, y2: 22 }));
    const tl = svgEl('text', { class: 'nl-target-label', x: 0, y: -28 });
    tl.textContent = 'X';
    this.targetM.appendChild(tl);
    this.estM = svgEl('g', { class: 'nl-est' });
    this.estM.appendChild(svgEl('line', { x1: 0, y1: -22, x2: 0, y2: 22 }));
    const el = svgEl('text', { class: 'nl-est-label', x: 0, y: 40 });
    el.textContent = 'est';
    this.estM.appendChild(el);

    this.g.append(this.proj, this.axis, this.screen, this.targetM, this.estM);
    this.ctx.svg.appendChild(this.g);
  }

  private px(v: number): number {
    const s = this.state;
    return ((v - s.lo) / (s.hi - s.lo)) * this.cfg.w;
  }

  protected render(): void {
    const s = this.state,
      w = this.cfg.w;
    // ticks across the window (nice-ish)
    this.ticks.replaceChildren();
    const span = s.hi - s.lo;
    const stepv = niceStep(span);
    const first = Math.ceil(s.lo / stepv) * stepv;
    for (let v = first; v <= s.hi + 1e-9; v += stepv) {
      const x = this.px(v);
      this.ticks.appendChild(svgEl('line', { class: 'nl-tick', x1: x, y1: -6, x2: x, y2: 6 }));
    }
    // target marker: clamp with an off-screen arrow if outside window
    const tx = this.px(this.cfg.target);
    const clamped = tx < 0 ? 0 : tx > w ? w : tx;
    const off = tx < 0 || tx > w;
    this.targetM.setAttribute('transform', `translate(${clamped},0)`);
    this.targetM.classList.toggle('off', off);
    (this.targetM.querySelector('.nl-target-label') as SVGTextElement).textContent = off
      ? tx < 0
        ? '← X'
        : 'X →'
      : 'X';
    // estimate marker
    this.estM.setAttribute('transform', `translate(${this.px(s.est)},0)`);
    this.estM.style.opacity = String(s.showEst);
    // screen: the target's device position uses the SAME mapping.
    this.proj.style.opacity = String(s.showProjection);
    this.proj.replaceChildren();
    const sxTarget = clamped;
    // coarse pixel cells on the screen strip -> the "low-resolution ruler"
    const cells = 20,
      cw = w / cells;
    for (let i = 0; i <= cells; i++) {
      this.proj.appendChild(
        svgEl('line', {
          class: 'nl-cell',
          x1: i * cw,
          y1: SCREEN_DY - 14,
          x2: i * cw,
          y2: SCREEN_DY + 14,
        }),
      );
    }
    // the lit cell = the one pixel-bucket the value falls in
    const litI = Math.max(0, Math.min(cells - 1, Math.floor(sxTarget / cw)));
    this.proj.appendChild(
      svgEl('rect', { class: 'nl-lit', x: litI * cw, y: SCREEN_DY - 14, width: cw, height: 28 }),
    );
    // connectors: the whole visible window projects onto the whole screen
    for (const [ax, sxs] of [
      [0, 0],
      [w, w],
    ] as const) {
      this.proj.appendChild(
        svgEl('line', { class: 'nl-connector', x1: ax, y1: 12, x2: sxs, y2: SCREEN_DY - 14 }),
      );
    }
    // the ray from the value on the axis down to the pixel it lights
    this.proj.appendChild(
      svgEl('line', {
        class: 'nl-ray',
        x1: clamped,
        y1: 12,
        x2: (litI + 0.5) * cw,
        y2: SCREEN_DY - 14,
      }),
    );
  }

  override destroy(): void {
    super.destroy();
    this.g?.remove();
  }
}

function niceStep(span: number): number {
  const raw = span / 8;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / p;
  return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * p;
}
