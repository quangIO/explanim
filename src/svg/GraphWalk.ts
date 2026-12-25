// Node-link diagram with a highlighted path and optional shortcut.
import { arrowhead } from './definitions.js';
import { BasePrimitive } from '../core/primitive.js';
import type { Surface } from '../core/types.js';
import { svgEl } from '../core/dom.js';

export interface GraphWalkNode {
  id: string;
  label: string;
  nx: number;
  ny: number;
}
export interface GraphWalkEdge {
  from: string;
  to: string;
  field: string;
  alt?: boolean;
}
export interface GraphWalkCfg {
  x: number;
  y: number;
  nodes: GraphWalkNode[];
  edges: GraphWalkEdge[]; // primary edges first (ordering drives `active`), alt edges may follow
  title?: string;
  nodeW?: number;
  nodeH?: number;
  traveller?: boolean; // scenes may supply their own continuous character
}
export interface GraphWalkState {
  active: number; // index into cfg.edges (primary ordering); -1 = none
  reached: number; // number of nodes visited along the primary path
  showAlt: boolean; // reveal alt (shortcut) edges
}

export class GraphWalk extends BasePrimitive<GraphWalkCfg, GraphWalkState> {
  readonly surface: Surface = 'svg';
  private head = '';
  private activeHead = '';
  private g!: SVGGElement;
  private nodeEls = new Map<string, SVGGElement>();
  private edgeEls: Array<{
    line: SVGPathElement;
    label: SVGTextElement;
    bg: SVGRectElement;
    edge: GraphWalkEdge;
  }> = [];
  private nw = 190;
  private nh = 52;
  private labelsG = svgEl('g', { class: 'gw-labels' });
  private traveller = svgEl('circle', {
    r: 4,
    fill: 'var(--accent)',
    opacity: 0,
    'data-pointer-travel': '',
  });
  private routes: Array<[number, number, number, number]> = [];

  protected initial(): GraphWalkState {
    return { active: -1, reached: 0, showAlt: false };
  }

  protected build(): void {
    const c = this.cfg;
    this.nw = c.nodeW ?? 190;
    this.nh = c.nodeH ?? 52;
    this.g = svgEl('g', { transform: `translate(${c.x},${c.y})` });

    // arrowhead markers (defined once)
    const defs = svgEl('defs');
    this.head = arrowhead(defs, 'gw-arrowhead', 10);
    this.activeHead = arrowhead(defs, 'gw-arrowhead active', 10);
    this.g.appendChild(defs);

    if (c.title) {
      const t = svgEl('text', { x: 0, y: -16, class: 'gw-title' });
      t.textContent = c.title;
      this.g.appendChild(t);
    }

    // edges first (drawn under nodes)
    const nodeById = new Map(c.nodes.map((n) => [n.id, n]));
    for (const edge of c.edges) {
      const a = nodeById.get(edge.from);
      const b = nodeById.get(edge.to);
      if (!a || !b) continue;
      const [x1, y1] = this.anchor(a, b);
      const [x2, y2] = this.anchor(b, a);
      if (!edge.alt) this.routes.push([x1, y1, x2, y2]);
      const line = svgEl('path', {
        class: 'gw-edge' + (edge.alt ? ' edge-alt' : ''),
        d: this.pathD(x1, y1, x2, y2),
        'marker-end': this.head,
      });
      // offset the label perpendicular to the edge so it sits BESIDE the line,
      // not on it (a vertical edge would otherwise strike through its label).
      const vertical = Math.abs(y2 - y1) > Math.abs(x2 - x1);
      const side = (x1 + x2) / 2 > 640 ? -1 : 1;
      const lx = (x1 + x2) / 2 + (vertical ? side * (edge.field.length * 3.6 + 14) : 0);
      const ly =
        (y1 + y2) / 2 +
        (vertical ? 0 : edge.alt ? -12 : y1 > 400 ? this.nh / 2 + 22 : -this.nh / 2 - 14);
      // opaque backing so the field label reads cleanly over the line/boxes
      const bg = svgEl('rect', {
        class: 'gw-edge-label-bg' + (edge.alt ? ' edge-alt' : ''),
        x: lx - edge.field.length * 3.6 - 4,
        y: ly - 11,
        width: edge.field.length * 7.2 + 8,
        height: 15,
        rx: 0,
      });
      const label = svgEl('text', {
        x: lx,
        y: ly,
        class: 'gw-edge-label' + (edge.alt ? ' edge-alt' : ''),
      });
      label.textContent = edge.field;
      this.g.appendChild(line);
      this.labelsG.appendChild(bg);
      this.labelsG.appendChild(label);
      this.edgeEls.push({ line, label, bg, edge });
    }

    // nodes (over the edges)
    for (const n of c.nodes) {
      const ng = svgEl('g', {
        class: 'gw-node',
        'data-layout-box': 12,
        transform: `translate(${n.nx},${n.ny})`,
      });
      ng.appendChild(
        svgEl('rect', {
          class: 'gw-node-box',
          width: this.nw,
          height: this.nh,
          rx: 0,
          x: -this.nw / 2,
          y: -this.nh / 2,
        }),
      );
      const label = svgEl('text', { x: 0, y: 5, class: 'gw-node-label' });
      label.textContent = n.label;
      ng.appendChild(label);
      this.g.appendChild(ng);
      this.nodeEls.set(n.id, ng);
    }

    // edge labels ON TOP of nodes so field names are never clipped by a box
    this.g.appendChild(this.labelsG);
    this.g.appendChild(this.traveller);

    this.ctx.svg.appendChild(this.g);
  }

  protected render(): void {
    const s = this.state;
    const primary = this.cfg.edges.filter((e) => !e.alt);
    // A fractional read is visible as a traversal along the connected edge.
    // Node identity is revealed only once the read reaches its destination.
    const route = this.routes[s.active];
    const progress = s.reached - Math.floor(s.reached);
    this.traveller.setAttribute(
      'opacity',
      route && this.cfg.traveller !== false
        ? String(Math.min(1, progress * 10, (1 - progress) * 10))
        : '0',
    );
    if (route) {
      const [x1, y1, x2, y2] = route;
      this.traveller.setAttribute('cx', String(x1 + (x2 - x1) * progress));
      this.traveller.setAttribute('cy', String(y1 + (y2 - y1) * progress));
    }

    // node visited/current state follows the primary path order
    const order: string[] = [];
    if (primary.length) {
      order.push(primary[0].from);
      for (const e of primary) order.push(e.to);
    }
    const currentId = order[Math.max(0, Math.min(Math.floor(s.reached) - 1, order.length - 1))];
    this.nodeEls.forEach((ng, id) => {
      const idx = order.indexOf(id);
      const visited = idx >= 0 && idx < Math.floor(s.reached);
      const current = id === currentId && s.reached > 0 && s.reached <= order.length;
      ng.classList.toggle('visited', visited);
      ng.classList.toggle('current', current);
    });

    // edge state
    this.edgeEls.forEach(({ line, label, bg, edge }) => {
      const isAlt = !!edge.alt;
      const primaryIdx = isAlt ? -1 : primary.indexOf(edge);
      const active = !isAlt && primaryIdx === s.active;
      const traversed = !isAlt && primaryIdx >= 0 && primaryIdx < s.active;
      const shown = !isAlt || s.showAlt;
      for (const el of [line, label]) {
        el.classList.toggle('active', active);
        el.classList.toggle('visited', traversed);
      }
      for (const el of [line, label, bg]) el.style.opacity = shown ? '' : '0';
      line.setAttribute('marker-end', active ? this.activeHead : this.head);
    });
  }

  /** edge anchor point on node `from`'s border facing node `to`. */
  private anchor(from: GraphWalkNode, to: GraphWalkNode): [number, number] {
    const dx = to.nx - from.nx,
      dy = to.ny - from.ny;
    const hw = this.nw / 2,
      hh = this.nh / 2;
    if (dx === 0 && dy === 0) return [from.nx, from.ny];
    const scale = Math.min(
      Math.abs(dx) ? hw / Math.abs(dx) : Infinity,
      Math.abs(dy) ? hh / Math.abs(dy) : Infinity,
    );
    return [from.nx + dx * scale, from.ny + dy * scale];
  }

  private pathD(x1: number, y1: number, x2: number, y2: number): string {
    return `M${x1},${y1} L${x2},${y2}`;
  }

  override destroy(): void {
    super.destroy();
    this.g?.remove();
    this.nodeEls.clear();
    this.edgeEls.length = this.routes.length = 0;
    this.labelsG.replaceChildren();
  }
}
