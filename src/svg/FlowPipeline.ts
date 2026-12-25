// Two lifelines with directed messages and a running counter.
import { arrowhead } from './definitions.js';
import { BasePrimitive } from '../core/primitive.js';
import type { Surface } from '../core/types.js';
import { svgEl } from '../core/dom.js';

export interface FlowRow {
  id: string;
  label: string;
  dir: 'lr' | 'rl' | 'none';
  note?: string;
}
export interface FlowPipelineCfg {
  x: number;
  y: number;
  boxW?: number; // default 260
  boxH?: number; // default 52
  span?: number; // distance between lifelines (default boxW + 320)
  leftTitle?: string;
  rightTitle?: string;
  rows: FlowRow[];
  counterLabel?: string;
  title?: string;
}
export interface FlowPipelineState {
  step: number; // reveal/highlight rows 0..step (-1 = none)
  counter?: number; // optional running total
}

const GAP = 30;

export class FlowPipeline extends BasePrimitive<FlowPipelineCfg, FlowPipelineState> {
  readonly surface: Surface = 'svg';
  private head = '';
  private activeHead = '';
  private g!: SVGGElement;
  private rows: SVGGElement[] = [];
  private counterText: SVGTextElement | null = null;
  private boxW = 260;
  private boxH = 52;
  private span = 580;

  protected initial(): FlowPipelineState {
    return { step: -1, counter: undefined };
  }

  protected build(): void {
    const c = this.cfg;
    this.boxW = c.boxW ?? 260;
    this.boxH = c.boxH ?? 52;
    this.span = c.span ?? this.boxW + 320;
    const rowH = this.boxH + GAP;
    const totalH = c.rows.length * rowH;
    const L = 0,
      R = this.span; // the two lifelines

    this.g = svgEl('g', { transform: `translate(${c.x},${c.y})` });

    const defs = svgEl('defs');
    this.head = arrowhead(defs, 'fp-arrowhead');
    this.activeHead = arrowhead(defs, 'fp-arrowhead active');
    this.g.appendChild(defs);

    if (c.title) {
      const t = svgEl('text', { x: R / 2, y: -46, class: 'fp-title', 'text-anchor': 'middle' });
      t.textContent = c.title;
      this.g.appendChild(t);
    }
    // lifelines + headers
    this.g.appendChild(
      svgEl('line', { class: 'fp-lifeline fp-col-rule', x1: L, y1: -12, x2: L, y2: totalH }),
    );
    this.g.appendChild(
      svgEl('line', { class: 'fp-lifeline fp-col-rule', x1: R, y1: -12, x2: R, y2: totalH }),
    );
    if (c.leftTitle) {
      const t = svgEl('text', { x: L, y: -26, class: 'fp-title', 'text-anchor': 'middle' });
      t.textContent = c.leftTitle;
      this.g.appendChild(t);
    }
    if (c.rightTitle) {
      const t = svgEl('text', { x: R, y: -26, class: 'fp-title', 'text-anchor': 'middle' });
      t.textContent = c.rightTitle;
      this.g.appendChild(t);
    }

    c.rows.forEach((row, i) => {
      const rg = svgEl('g', { class: 'fp-row', 'data-id': row.id });
      const cy = i * rowH; // box top
      const midY = cy + this.boxH / 2; // arrow line
      const onLeft = row.dir === 'lr';
      const boxX = onLeft ? L : R - this.boxW; // lr: hug left rule; rl/none: hug right rule
      const box = svgEl('g', { class: 'fp-box', transform: `translate(${boxX},${cy})` });
      box.appendChild(
        svgEl('rect', { class: 'fp-box-rect', width: this.boxW, height: this.boxH, rx: 0 }),
      );
      const bl = svgEl('text', {
        x: this.boxW / 2,
        y: this.boxH / 2 + 5,
        class: 'fp-box-label',
        'text-anchor': 'middle',
      });
      bl.textContent = row.label;
      box.appendChild(bl);
      rg.appendChild(box);

      if (row.dir === 'lr' || row.dir === 'rl') {
        const fromX = onLeft ? L + this.boxW : R - this.boxW;
        const toX = onLeft ? R : L; // land ON the opposite lifeline
        rg.appendChild(
          svgEl('line', {
            class: 'fp-arrow',
            x1: fromX,
            y1: midY,
            x2: toX,
            y2: midY,
            'marker-end': this.head,
          }),
        );
        if (row.note) {
          const nt = svgEl('text', {
            x: (fromX + toX) / 2,
            y: midY - 11,
            class: 'fp-note',
            'text-anchor': 'middle',
          });
          nt.textContent = row.note;
          rg.appendChild(nt);
        }
      } else {
        // Self-message: a small loop hanging off the right lifeline
        rg.appendChild(
          svgEl('path', {
            class: 'fp-arrow',
            d: `M${R},${midY - 9} h26 v18 h-26`,
            'marker-end': this.head,
          }),
        );
      }
      this.rows.push(rg);
      this.g.appendChild(rg);
    });

    this.counterText = svgEl('text', {
      x: R / 2,
      y: totalH + 34,
      class: 'fp-counter',
      'text-anchor': 'middle',
      opacity: 0,
    });
    this.g.appendChild(this.counterText);
    this.ctx.svg.appendChild(this.g);
  }

  protected render(): void {
    const s = this.state;
    this.rows.forEach((rg, i) => {
      const revealed = s.step >= i,
        active = s.step === i;
      rg.classList.toggle('active', active);
      rg.classList.toggle('dim', revealed && !active);
      rg.setAttribute('opacity', revealed ? '1' : '0.12');
      const arrow = rg.querySelector('.fp-arrow');
      if (arrow) arrow.setAttribute('marker-end', active ? this.activeHead : this.head);
    });
    if (this.counterText) {
      if (s.counter == null) this.counterText.setAttribute('opacity', '0');
      else {
        this.counterText.setAttribute('opacity', '1');
        this.counterText.textContent = `${this.cfg.counterLabel ?? 'Total'} ${Math.round(s.counter).toLocaleString('en-US')}`;
      }
    }
  }

  override destroy(): void {
    super.destroy();
    this.g?.remove();
    this.rows.length = 0;
    this.counterText = null;
  }
}
