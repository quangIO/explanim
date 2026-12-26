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
  canvas: HTMLCanvasElement;
  readonly cam: Camera = ortho2D();
  readonly size: StageSize;
  private readonly restoreHost: () => void;
  private readonly cameraListeners = new Set<(cam: Camera) => void>();
  private _canvasActive = false;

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
    this.canvas = this.createCanvas();
    this.svg = svgEl('svg', {
      class: 'layer layer-svg',
      viewBox: `0 0 ${width} ${height}`,
      preserveAspectRatio: 'xMidYMid meet',
    });
    this.dom = document.createElement('div');
    this.dom.className = 'layer layer-dom';
    this.root.append(this.canvas, this.svg, this.dom);
  }

  private createCanvas(): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.className = 'layer layer-canvas';
    canvas.width = this.size.width;
    canvas.height = this.size.height;
    const rawGetContext = canvas.getContext.bind(canvas);
    canvas.getContext = ((...args: Parameters<HTMLCanvasElement['getContext']>) => {
      const ctx = rawGetContext(...args);
      if (ctx) {
        this._canvasActive = true;
        canvas.dataset.canvasActive = 'true';
      }
      return ctx;
    }) as HTMLCanvasElement['getContext'];
    return canvas;
  }

  get canvasActive(): boolean {
    return this._canvasActive;
  }

  onCamera(listener: (cam: Camera) => void): () => void {
    this.cameraListeners.add(listener);
    return () => this.cameraListeners.delete(listener);
  }

  applyCamera(patch?: Partial<Camera>): void {
    if (patch) Object.assign(this.cam, patch);
    if (this.cam.fovy === 0) {
      const { width, height } = this.size;
      const zoom = Math.max(1e-4, Number.isFinite(this.cam.zoom) ? this.cam.zoom : 1);
      const x = Number.isFinite(this.cam.x) ? this.cam.x : 0;
      const y = Number.isFinite(this.cam.y) ? this.cam.y : 0;
      const vw = width / zoom;
      const vh = height / zoom;
      this.svg.setAttribute(
        'viewBox',
        `${width / 2 + x - vw / 2} ${height / 2 + y - vh / 2} ${vw} ${vh}`,
      );
      const identity = zoom === 1 && x === 0 && y === 0;
      for (const el of this.dom.querySelectorAll<HTMLElement>('[data-camera="world"]')) {
        if (identity) {
          el.style.removeProperty('transform');
          el.style.removeProperty('transform-origin');
        } else {
          const left = Number.parseFloat(el.style.left) || 0;
          const top = Number.parseFloat(el.style.top) || 0;
          el.style.transformOrigin = `${width / 2 - left}px ${height / 2 - top}px`;
          el.style.transform = `scale(${zoom}) translate(${-x}px, ${-y}px)`;
        }
      }
    }
    for (const listener of this.cameraListeners) listener(this.cam);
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
      onCamera: (listener) => this.onCamera(listener),
      applyCamera: (patch) => this.applyCamera(patch),
    };
  }

  clear(): void {
    // Keep the layer elements and never acquire a Canvas2D context here:
    // that would prevent a WebGL renderer from using the shared canvas.
    this.cameraListeners.clear();
    Object.assign(this.cam, ortho2D());
    this.svg.setAttribute('viewBox', `0 0 ${this.size.width} ${this.size.height}`);
    if (this._canvasActive) {
      const fresh = this.createCanvas();
      this.canvas.replaceWith(fresh);
      this.canvas = fresh;
      this._canvasActive = false;
    } else {
      delete this.canvas.dataset.canvasActive;
    }
    this.svg.replaceChildren();
    this.dom.replaceChildren();
  }

  destroy(): void {
    this.cameraListeners.clear();
    this.canvas.remove();
    this.svg.remove();
    this.dom.remove();
    this.restoreHost();
  }
}
