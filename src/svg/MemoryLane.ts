// Reconcile a row of labeled memory slots by ID and highlight a write between slots.
import { BasePrimitive } from '../core/primitive.js';
import type { Surface } from '../core/types.js';
import { svgEl } from '../core/dom.js';

export interface MemoryLaneSlot {
  id: string;
  label: string;
  kind: string; // 'pad'|'pin'|'victim'|'cushion'|'hole'|'overflow'|'payload'|'free'
}
export interface MemoryLaneCfg {
  x: number;
  y: number;
  slotW?: number; // default 150
  slotH?: number; // default 90
  gap?: number; // default 8
  slots: MemoryLaneSlot[];
  title?: string;
}
export interface MemoryLaneState {
  slots: MemoryLaneSlot[];
  oobFrom: number; // slot index the OOB write starts from (-1 = none)
  oobTo: number; // slot index it cascades into (-1 = none)
  highlight: number; // slot index to ring (-1 = none)
}

export class MemoryLane extends BasePrimitive<MemoryLaneCfg, MemoryLaneState> {
  readonly surface: Surface = 'svg';
  private g!: SVGGElement;
  private slotsG!: SVGGElement;
  private fxG!: SVGGElement;
  private ring!: SVGRectElement;
  private nodes = new Map<string, SVGGElement>();
  private slotW = 150;
  private slotH = 90;
  private gap = 8;

  protected initial(): MemoryLaneState {
    return { slots: this.cfg.slots.map((s) => ({ ...s })), oobFrom: -1, oobTo: -1, highlight: -1 };
  }

  protected build(): void {
    const c = this.cfg;
    this.slotW = c.slotW ?? 150;
    this.slotH = c.slotH ?? 90;
    this.gap = c.gap ?? 8;
    this.g = svgEl('g', { transform: `translate(${c.x},${c.y})` });
    if (c.title) {
      const t = svgEl('text', { x: 0, y: -14, class: 'ml-title' });
      t.textContent = c.title;
      this.g.appendChild(t);
    }
    this.slotsG = svgEl('g', { class: 'ml-slots' });
    this.fxG = svgEl('g', { class: 'ml-fx' });
    this.g.appendChild(this.slotsG);
    this.g.appendChild(this.fxG);
    this.ring = svgEl('rect', {
      class: 'ml-highlight',
      width: this.slotW + 8,
      height: this.slotH + 8,
      y: -4,
      opacity: 0,
    });
    this.g.appendChild(this.ring);
    this.ctx.svg.appendChild(this.g);
  }

  private slotX(i: number): number {
    return i * (this.slotW + this.gap);
  }

  private makeSlot(): SVGGElement {
    const g = svgEl('g', { class: 'slot', 'data-layout-box': 12 });
    g.appendChild(
      svgEl('rect', { class: 'slot-box', width: this.slotW, height: this.slotH, rx: 0 }),
    );
    g.appendChild(svgEl('text', { class: 'slot-label', x: this.slotW / 2, y: this.slotH / 2 + 5 }));
    return g;
  }

  protected render(): void {
    const s = this.state;
    const seen = new Set<string>();

    s.slots.forEach((slot, i) => {
      seen.add(slot.id);
      let node = this.nodes.get(slot.id);
      if (!node) {
        node = this.makeSlot();
        this.nodes.set(slot.id, node);
        this.slotsG.appendChild(node);
      }
      const tx = this.slotX(i);
      // Rendering must not launch animations outside the scene's clock.
      node.setAttribute('transform', `translate(${tx},0)`);
      // reset kind classes, then apply the current one
      node.setAttribute('class', `slot slot-${slot.kind}`);
      const label = node.querySelector('.slot-label') as SVGTextElement;
      label.textContent = slot.label;
    });

    // remove slots no longer present
    for (const [id, node] of this.nodes) {
      if (!seen.has(id)) {
        node.remove();
        this.nodes.delete(id);
      }
    }

    this.renderOob();
    this.ring.setAttribute('x', String(this.slotX(s.highlight) - 4));
    this.ring.setAttribute('opacity', s.highlight >= 0 ? '1' : '0');
  }

  private renderOob(): void {
    const s = this.state;
    this.fxG.replaceChildren();
    if (s.oobFrom < 0 || s.oobTo < 0) return;
    // Keep the write below the labels. A single open arrow replaces the
    // translucent wedge and jagged seam that painted over the neighbouring box.
    const y = this.slotH - 24;
    const x0 = this.slotX(s.oobFrom) + this.slotW * 0.52;
    const blocked = s.slots[s.oobTo]?.kind === 'free';
    const x1 = blocked
      ? this.slotX(s.oobTo) - this.gap / 2
      : this.slotX(s.oobTo) + this.slotW * 0.34;
    const end = blocked
      ? `M ${x1} ${y - 7} V ${y + 7}`
      : `M ${x1 - 10} ${y - 6} L ${x1} ${y} L ${x1 - 10} ${y + 6}`;
    this.fxG.appendChild(
      svgEl('path', {
        class: 'oob-arrow',
        d: `M ${x0} ${y} H ${x1} ${end}`,
      }),
    );
  }

  override destroy(): void {
    super.destroy();
    this.g?.remove();
    this.nodes.clear();
  }
}
