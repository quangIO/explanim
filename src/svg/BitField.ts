// Split an integer into labeled fields and highlight the active field.
import { BasePrimitive } from '../core/primitive.js';
import type { Surface } from '../core/types.js';
import { svgEl } from '../core/dom.js';

export interface BitFieldField {
  label: string; // caption under the group
  hi: number; // high bit index (inclusive), MSB side
  lo: number; // low bit index (inclusive), LSB side
  cls?: string; // extra CSS class for coloring
}
export interface BitFieldCfg {
  value: number; // initial value (shown as (value>>>0) over `bits`)
  bits?: number; // width in bits, default 32
  x: number;
  y: number;
  cell?: number; // cell size (px), default 22
  fields?: BitFieldField[]; // labeled groups (e.g. sign/exp/mantissa)
  title?: string;
}
export interface BitFieldState {
  value: number; // current value (bits taken from value>>>0)
  highlight: number; // field index to emphasize (-1 = none)
  dim: number; // 0..1 overall emphasis (for to())
}

export class BitField extends BasePrimitive<BitFieldCfg, BitFieldState> {
  readonly surface: Surface = 'svg';
  private g!: SVGGElement;
  private bitCells: SVGGElement[] = [];
  private fieldGroups: SVGGElement[] = [];
  private cell = 22;
  private bits = 32;
  private nextLabelX = 0;

  protected initial(): BitFieldState {
    return { value: this.cfg.value, highlight: -1, dim: 1 };
  }

  protected build(): void {
    const c = this.cfg;
    this.cell = c.cell ?? 22;
    this.bits = c.bits ?? 32;
    this.g = svgEl('g', { transform: `translate(${c.x},${c.y})` });
    if (c.title) {
      const t = svgEl('text', { x: 0, y: -14, class: 'bf-title' });
      t.textContent = c.title;
      this.g.appendChild(t);
    }
    // bit cells, MSB (index bits-1) on the left, LSB (index 0) on the right
    for (let col = 0; col < this.bits; col++) {
      const cg = svgEl('g', { transform: `translate(${col * this.cell},0)`, 'data-layout-box': 1 });
      cg.appendChild(
        svgEl('rect', { class: 'bf-cell', width: this.cell - 3, height: this.cell, rx: 0 }),
      );
      const t = svgEl('text', { x: (this.cell - 3) / 2, y: this.cell / 2 + 4, class: 'bf-bit' });
      t.textContent = '0';
      cg.appendChild(t);
      this.bitCells.push(cg);
      this.g.appendChild(cg);
    }
    // field group underlines + labels
    (c.fields ?? []).forEach((f) => {
      // field bit indices [lo..hi] -> columns; column for bit b is (bits-1-b)
      const colHi = this.bits - 1 - f.hi; // leftmost column of the group
      const colLo = this.bits - 1 - f.lo; // rightmost column of the group
      const x0 = colHi * this.cell;
      const w = (colLo - colHi + 1) * this.cell - 3;
      const fg = svgEl('g', { class: `bf-field ${f.cls ?? ''}` });
      fg.appendChild(
        svgEl('rect', {
          class: 'bf-field-underline',
          x: x0,
          y: this.cell + 4,
          width: w,
          height: 4,
          rx: 0,
        }),
      );
      // Left-align each label at its group start, but never let it overlap the
      // previous label: push it right to keep a min gap. This stops a narrow
      // field's label (e.g. the 1-bit "sign") from colliding with "exponent".
      const approxW = f.label.length * 6.2 + 8; // ~10px uppercase
      const lx = Math.max(x0, this.nextLabelX);
      this.nextLabelX = lx + approxW;
      const lab = svgEl('text', {
        x: lx,
        y: this.cell + 24,
        class: 'bf-label',
        'text-anchor': 'start',
      });
      lab.textContent = f.label;
      fg.appendChild(lab);
      this.fieldGroups.push(fg);
      this.g.appendChild(fg);
    });
    this.ctx.svg.appendChild(this.g);
  }

  protected render(): void {
    const s = this.state;
    const v = s.value >>> 0; // 32-bit view (odometer-safe)
    this.g.setAttribute('opacity', String(0.35 + 0.65 * s.dim));
    this.bitCells.forEach((cg, col) => {
      const bit = this.bits - 1 - col; // column -> bit index
      const on = bit < 32 ? ((v >>> bit) & 1) === 1 : false;
      const t = cg.querySelector('.bf-bit') as SVGTextElement;
      t.textContent = on ? '1' : '0';
      cg.classList.toggle('bit-1', on);
      cg.classList.toggle('bit-0', !on);
      // highlight cells belonging to the highlighted field
      const f = (this.cfg.fields ?? [])[s.highlight];
      const inHl = !!f && bit >= f.lo && bit <= f.hi;
      cg.classList.toggle('bf-highlight', inHl);
    });
    this.fieldGroups.forEach((fg, i) => fg.classList.toggle('hl', i === s.highlight));
  }

  override destroy(): void {
    super.destroy();
    this.g?.remove();
    this.bitCells.length = this.fieldGroups.length = 0;
    this.nextLabelX = 0;
  }
}
