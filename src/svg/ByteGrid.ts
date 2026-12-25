// A row of bytes with a sliding window and a reinterpretation overlay.
import { BasePrimitive } from '../core/primitive.js';
import type { Surface } from '../core/types.js';
import { svgEl } from '../core/dom.js';

export interface ByteGridCfg {
  bytes: number[]; // the raw bytes shown
  x: number;
  y: number;
  cell?: number; // cell size (px), default 40
  /** Optional reinterpretations relative to the moving window. */
  overlays?: Record<
    string,
    readonly { offset: number; length: number; label: string; className?: string }[]
  >;
  labels?: string[]; // optional per-byte captions under cells
  title?: string;
}
export interface ByteGridState {
  win: number; // window start index (-1 = none)
  winLen: number; // window length in bytes
  maskLow: number; // if >0, low N *bits* being zeroed (sweep viz)
  overlay: string;
  emph: number; // 0..1 window emphasis (for to())
}

export class ByteGrid extends BasePrimitive<ByteGridCfg, ByteGridState> {
  readonly surface: Surface = 'svg';
  private g!: SVGGElement;
  private cells: SVGGElement[] = [];
  private winRect!: SVGRectElement;
  private overlayG!: SVGGElement;
  private currentOverlay = '';
  private cell = 40;

  protected initial(): ByteGridState {
    return { win: -1, winLen: 4, maskLow: 0, overlay: 'none', emph: 1 };
  }

  protected build(): void {
    const c = this.cfg;
    this.cell = c.cell ?? 40;
    this.g = svgEl('g', { transform: `translate(${c.x},${c.y})` });
    if (c.title)
      this.g.appendChild(svgEl('text', { x: 0, y: -14, class: 'bg-title' })).textContent = c.title;
    this.winRect = svgEl('rect', {
      class: 'bg-window',
      rx: 0,
      y: -4,
      height: this.cell + 8,
      width: 0,
      x: 0,
      opacity: 0,
    });
    c.bytes.forEach((b, i) => {
      const cg = svgEl('g', { transform: `translate(${i * this.cell},0)`, 'data-layout-box': 3 });
      cg.appendChild(
        svgEl('rect', { class: 'bg-cell', width: this.cell - 4, height: this.cell, rx: 0 }),
      );
      const t = svgEl('text', { x: (this.cell - 4) / 2, y: this.cell / 2 + 5, class: 'bg-hex' });
      t.textContent = b.toString(16).toUpperCase().padStart(2, '0');
      cg.appendChild(t);
      if (c.labels?.[i]) {
        const lab = svgEl('text', {
          x: (this.cell - 4) / 2,
          y: this.cell + 16,
          class: 'bg-caption',
          'data-outside-box': '',
        });
        lab.textContent = c.labels[i];
        cg.appendChild(lab);
      }
      this.cells.push(cg);
      this.g.appendChild(cg);
    });
    this.overlayG = svgEl('g', { class: 'bg-overlay' });
    this.g.appendChild(this.overlayG);
    // The selection is painted last so moving across cells cannot erase an edge.
    this.g.appendChild(this.winRect);
    this.ctx.svg.appendChild(this.g);
  }

  protected render(): void {
    const s = this.state,
      cell = this.cell;
    // window highlight
    if (s.win >= 0 && s.winLen > 0) {
      this.winRect.setAttribute('x', String(s.win * cell - 2));
      this.winRect.setAttribute('width', String(s.winLen * cell));
      this.winRect.setAttribute('opacity', String(0.9 * s.emph));
    } else this.winRect.setAttribute('opacity', '0');
    // per-cell state classes
    this.cells.forEach((cg, i) => {
      const inWin = s.win >= 0 && i >= s.win && i < s.win + s.winLen;
      cg.classList.toggle('in-window', inWin);
      const hex = cg.querySelector('.bg-hex') as SVGTextElement;
      // mask sweep: zero the low maskLow bits, shown by dimming affected bytes
      if (s.maskLow > 0) {
        const byteFromLow = Math.floor(s.maskLow / 8);
        const fullyZeroed = i < byteFromLow; // little-endian low bytes first
        cg.classList.toggle('masked', fullyZeroed);
        if (fullyZeroed) hex.textContent = '00';
        else {
          const partial = i === byteFromLow ? Math.floor(s.maskLow) % 8 : 0;
          const value = (this.cfg.bytes[i] ?? 0) & (0xff << partial);
          hex.textContent = value.toString(16).toUpperCase().padStart(2, '0');
        }
      } else {
        cg.classList.remove('masked');
        hex.textContent = (this.cfg.bytes[i] ?? 0).toString(16).toUpperCase().padStart(2, '0');
      }
    });
    this.renderOverlay();
  }

  private renderOverlay(): void {
    const s = this.state;
    this.overlayG.style.display = s.win < 0 ? 'none' : '';
    this.overlayG.setAttribute('transform', `translate(${s.win * this.cell},0)`);
    if (s.overlay === this.currentOverlay) return;
    this.currentOverlay = s.overlay;
    this.overlayG.replaceChildren();
    const cell = this.cell,
      y = this.cell + 34;
    const span = (from: number, len: number, label: string, cls: string) => {
      const g = svgEl('g');
      g.appendChild(
        svgEl('rect', {
          class: `bg-reint ${cls}`,
          x: from * cell - 2,
          y,
          width: len * cell - 4,
          height: 28,
          rx: 0,
        }),
      );
      const t = svgEl('text', {
        x: from * cell - 4 + (len * cell) / 2,
        y: y + 19,
        class: 'bg-reint-label',
      });
      t.textContent = label;
      g.appendChild(t);
      return g;
    };
    const overlays = this.cfg.overlays ?? {
      float: [{ offset: 0, length: 4, label: 'float32', className: 'f' }],
    };
    if (Object.hasOwn(overlays, s.overlay))
      for (const field of overlays[s.overlay]) {
        this.overlayG.append(span(field.offset, field.length, field.label, field.className ?? ''));
      }
  }

  override destroy(): void {
    super.destroy();
    this.g?.remove();
    this.cells.length = 0;
    this.currentOverlay = '';
  }
}
