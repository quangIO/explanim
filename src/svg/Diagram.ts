// Declarative nodes and border-attached edges. Each edge owns one path and label.
import { arrowhead } from './definitions.js';
import { BasePrimitive } from '../core/primitive.js';
import type { Surface } from '../core/types.js';
import { svgEl } from '../core/dom.js';
import {
  borderToward,
  sideMid,
  center,
  perp,
  type Rect,
  type Pt,
  type Side,
} from '../core/geom.js';

export interface DiagramNode {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  label?: string;
  sub?: string;
  kind?: string; // kind -> fill (see KIND)
}
export interface DiagramEdge {
  from: string;
  to: string;
  label?: string;
  kind?: 'flow' | 'oob' | 'ref'; // arrow styling
  fromSide?: Side;
  toSide?: Side;
  dashed?: boolean;
}
export interface DiagramCfg {
  x: number;
  y: number;
  nodes: DiagramNode[];
  edges: DiagramEdge[];
}
export interface DiagramState {
  nodes: number; // reveal first N nodes (cfg order); -1 => all
  edges: number; // reveal first N edges; -1 => all
  active: number; // active edge index (-1 none)
  highlight: string; // highlighted node id ('' none)
  struck: string; // node id shown struck-through/dimmed ('' none)
}

const KIND: Record<string, string> = {
  pad: '--k-pad',
  pin: '--k-pin',
  victim: '--k-victim',
  cushion: '--k-cushion',
  overflow: '--k-overflow',
  payload: '--k-payload',
  surface: '--surface',
  cool: '--k-pin',
  gold: '--k-victim',
};
const EDGE_KIND: Record<string, string> = { flow: 'dg-flow', oob: 'dg-oob', ref: 'dg-ref' };

export class Diagram extends BasePrimitive<DiagramCfg, DiagramState> {
  readonly surface: Surface = 'svg';
  private g!: SVGGElement;
  private edgeLayer!: SVGGElement;
  private nodeLayer!: SVGGElement;
  private labelLayer!: SVGGElement;
  private nodeEls = new Map<string, SVGGElement>();
  private edges: Array<{ path: SVGPathElement; label: SVGGElement; head: string }> = [];
  private activeHead = '';
  private rects = new Map<string, Rect>();

  protected initial(): DiagramState {
    return { nodes: -1, edges: -1, active: -1, highlight: '', struck: '' };
  }

  protected build(): void {
    const c = this.cfg;
    this.g = svgEl('g', { transform: `translate(${c.x},${c.y})` });
    // one set of arrowhead markers, per edge kind + an active variant
    const defs = svgEl('defs');
    const heads = {
      flow: arrowhead(defs, 'dg-head-flow'),
      oob: arrowhead(defs, 'dg-head-oob'),
      ref: arrowhead(defs, 'dg-head-ref'),
    };
    this.activeHead = arrowhead(defs, 'dg-head-active');
    this.g.appendChild(defs);
    this.edgeLayer = svgEl('g');
    this.nodeLayer = svgEl('g');
    this.labelLayer = svgEl('g');
    this.g.append(this.edgeLayer, this.nodeLayer, this.labelLayer); // labels on top
    this.ctx.svg.appendChild(this.g); // mounted first, so labels can be measured

    for (const n of c.nodes) {
      this.rects.set(n.id, { x: n.x, y: n.y, w: n.w, h: n.h });
      const ng = svgEl('g', { class: 'dg-node' });
      const fill = n.kind && KIND[n.kind] ? `var(${KIND[n.kind]})` : 'var(--bg)';
      ng.appendChild(
        svgEl('rect', {
          class: 'dg-node-box',
          x: n.x,
          y: n.y,
          width: n.w,
          height: n.h,
          rx: 0,
          fill,
          ...(n.kind === 'hole' || n.kind === 'free'
            ? { fill: 'none', stroke: 'var(--faint)', 'stroke-dasharray': '4 4' }
            : {}),
        }),
      );
      const light = n.kind && !['surface', undefined].includes(n.kind);
      const lab = svgEl('text', {
        class: 'dg-node-label',
        x: n.x + n.w / 2,
        y: n.y + n.h / 2 + (n.sub ? -2 : 5),
        'text-anchor': 'middle',
        ...(light ? { fill: '#f4f1ea' } : {}),
      });
      lab.textContent = n.label ?? '';
      ng.appendChild(lab);
      if (n.sub) {
        const sub = svgEl('text', {
          class: 'dg-node-sub',
          x: n.x + n.w / 2,
          y: n.y + n.h / 2 + 16,
          'text-anchor': 'middle',
        });
        sub.textContent = n.sub;
        ng.appendChild(sub);
      }
      this.nodeLayer.appendChild(ng);
      this.nodeEls.set(n.id, ng);
    }
    for (const edge of c.edges) {
      const { a, b } = this.endpoints(edge);
      const kind = edge.kind ?? 'flow';
      const path = svgEl('path', {
        class: `dg-edge ${EDGE_KIND[kind]}`,
        d: `M${a.x},${a.y} L${b.x},${b.y}`,
        ...(edge.dashed ? { 'stroke-dasharray': '6 4' } : {}),
      });
      const label = svgEl('g');
      this.labelLayer.append(label);
      if (edge.label) {
        const normal = perp(a, b);
        const x = (a.x + b.x) / 2 + normal.x * 14;
        const y = (a.y + b.y) / 2 + normal.y * 14 + 4;
        const text = svgEl('text', {
          class: `dg-edge-label ${EDGE_KIND[kind]}`,
          x,
          y,
          'text-anchor': 'middle',
        });
        text.textContent = edge.label;
        label.append(text);
        const width = Math.ceil(text.getComputedTextLength()) + 10;
        text.before(
          svgEl('rect', {
            class: 'dg-edge-label-bg',
            x: x - width / 2,
            y: y - 12,
            width,
            height: 16,
          }),
        );
      }
      this.edgeLayer.append(path);
      this.edges.push({ path, label, head: heads[kind] });
    }
  }

  private endpoints(e: DiagramEdge): { a: Pt; b: Pt } {
    const ra = this.rects.get(e.from)!,
      rb = this.rects.get(e.to)!;
    const a =
      e.fromSide && e.fromSide !== 'auto' ? sideMid(ra, e.fromSide) : borderToward(ra, center(rb));
    const b =
      e.toSide && e.toSide !== 'auto' ? sideMid(rb, e.toSide) : borderToward(rb, center(ra));
    return { a, b };
  }

  protected render(): void {
    const s = this.state,
      c = this.cfg;
    const nShow = s.nodes < 0 ? c.nodes.length : s.nodes;
    const eShow = s.edges < 0 ? c.edges.length : s.edges;

    c.nodes.forEach((n, i) => {
      const ng = this.nodeEls.get(n.id)!;
      ng.style.opacity = i < nShow ? '1' : '0';
      ng.classList.toggle('hl', s.highlight === n.id);
      ng.classList.toggle('struck', s.struck === n.id);
    });

    this.edges.forEach(({ path, label, head }, i) => {
      const active = i === s.active;
      path.style.opacity = label.style.opacity = i < eShow ? '1' : '0';
      path.classList.toggle('active', active);
      label.classList.toggle('active', active);
      path.setAttribute('marker-end', active ? this.activeHead : head);
    });
  }

  override destroy(): void {
    super.destroy();
    this.g?.remove();
    this.edges.length = 0;
    this.nodeEls.clear();
    this.rects.clear();
  }
}
