import { Map, MercatorCoordinate, setWorkerUrl } from 'maplibre-gl';
import type { StyleSpecification } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { svgEl } from '../../core/dom.js';
import type { MapBackdrop, MapCamera } from './types.js';

setWorkerUrl(workerUrl);

export interface MapLibreBackdropOptions {
  style: StyleSpecification;
  unitMeters: number;
  landmarkLabel: string;
  anchor: { longitude: number; latitude: number; x: number; y: number };
}

/** A flat, noninteractive map. The lesson owns its clock and camera. */
export function createMapLibreBackdrop(options: MapLibreBackdropOptions): MapBackdrop {
  const anchor = MercatorCoordinate.fromLngLat([options.anchor.longitude, options.anchor.latitude]);
  const unit = anchor.meterInMercatorCoordinateUnits() * options.unitMeters;
  return {
    unitMeters: options.unitMeters,
    landmarkLabel: options.landmarkLabel,
    mount(parent, viewport, initial) {
      const host = svgEl('foreignObject', { ...viewport, 'data-map-viewport': 'true' });
      const container = document.createElement('div');
      container.style.cssText = 'width:100%;height:100%;pointer-events:none;background:#0c0c0c';
      host.appendChild(container);
      parent.appendChild(host);
      const view = (camera: MapCamera) => ({
        center: new MercatorCoordinate(
          anchor.x + (camera.centerX - options.anchor.x) * unit,
          anchor.y + (camera.centerY - options.anchor.y) * unit,
        ).toLngLat(),
        zoom: Math.log2(viewport.width / (camera.worldWidth * unit * 512)),
      });
      const ratio = () => {
        const matrix = host.getScreenCTM();
        const scale = matrix ? Math.hypot(matrix.a, matrix.b) : 1;
        return Math.min(3, Math.max(1, scale * window.devicePixelRatio));
      };
      const map = new Map({
        container,
        style: structuredClone(options.style),
        ...view(initial),
        interactive: false,
        attributionControl: false,
        renderWorldCopies: false,
        fadeDuration: 0,
        pixelRatio: ratio(),
        canvasContextAttributes: { preserveDrawingBuffer: true, antialias: false },
        // Latin labels are bundled with this map; avoid system-font differences.
        localIdeographFontFamily: false,
      });
      const resize = () => map.setPixelRatio(ratio());
      window.addEventListener('resize', resize);
      let previous = { ...initial };
      return {
        ready: map.once('idle').then(() => {}),
        setCamera(camera) {
          if (
            camera.centerX === previous.centerX &&
            camera.centerY === previous.centerY &&
            camera.worldWidth === previous.worldWidth
          )
            return;
          previous = { ...camera };
          map.jumpTo(view(camera));
        },
        destroy() {
          window.removeEventListener('resize', resize);
          map.remove();
          host.remove();
        },
      };
    },
  };
}
