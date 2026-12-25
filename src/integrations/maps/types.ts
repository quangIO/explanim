/** A geographic backdrop driven by the same world-space camera as an SVG lesson. */
export interface MapViewport {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MapCamera {
  centerX: number;
  centerY: number;
  worldWidth: number;
}

export interface MapBackdropView {
  readonly ready: Promise<void>;
  setCamera(camera: MapCamera): void;
  destroy(): void;
}

export interface MapBackdrop {
  readonly unitMeters: number;
  readonly landmarkLabel: string;
  mount(parent: SVGGElement, viewport: MapViewport, camera: MapCamera): MapBackdropView;
}
