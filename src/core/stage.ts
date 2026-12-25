// Layer composition: one shared coordinate space, three stacked layers.
//   WebGL canvas (back)  <  SVG (diagrams)  <  DOM overlay (crisp text)
// All read the same Camera. Text never goes through WebGL.
import { ortho2D, type Camera, type MountCtx } from './types.js';
import { svgEl } from './dom.js';
import { DEFAULT_STAGE_SIZE, resolveStageSize, setStageSize, type StageSize } from './size.js';

export const VIEW_W = DEFAULT_STAGE_SIZE.width,
  VIEW_H = DEFAULT_STAGE_SIZE.height;

export class Stage {
  readonly root: HTMLElement;
  readonly svg: SVGSVGElement;
  readonly dom: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  readonly cam: Camera = ortho2D();
  readonly size: StageSize;
  private readonly restoreHost: () => void;

  constructor(
    mount: HTMLElement,
    public reduced = false,
    size?: Partial<StageSize>,
  ) {
    this.size = resolveStageSize(size);
    const { width, height } = this.size;
    this.root = mount;
    const resetSize = setStageSize(this.root, this.size);
    const original = this.root.classList.contains('stage');
    const transitioning = this.root.dataset.transitioning;
    this.restoreHost = () => {
      resetSize();
      if (!original) this.root.classList.remove('stage');
      if (transitioning === undefined) delete this.root.dataset.transitioning;
      else this.root.dataset.transitioning = transitioning;
    };
    this.root.classList.add('stage');
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'layer layer-canvas';
    this.canvas.width = width;
    this.canvas.height = height;
    this.svg = svgEl('svg', {
      class: 'layer layer-svg',
      viewBox: `0 0 ${width} ${height}`,
      preserveAspectRatio: 'xMidYMid meet',
    });
    this.dom = document.createElement('div');
    this.dom.className = 'layer layer-dom';
    this.root.append(this.canvas, this.svg, this.dom);
  }

  /** A fresh MountCtx for a primitive (its own <g>/<div> subtrees are made by it). */
  ctx(): MountCtx {
    return {
      size: this.size,
      svg: this.svg,
      dom: this.dom,
      canvas: this.canvas,
      cam: this.cam,
      reduced: this.reduced,
    };
  }

  clear(): void {
    // Keep the layer elements and never acquire a Canvas2D context here:
    // that would prevent a WebGL renderer from using the shared canvas.
    this.svg.replaceChildren();
    this.dom.replaceChildren();
  }

  destroy(): void {
    this.canvas.remove();
    this.svg.remove();
    this.dom.remove();
    this.restoreHost();
  }
}
