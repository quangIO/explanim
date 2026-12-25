import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { SceneCrossfade } from '../src/integrations/three/SceneCrossfade.js';

function rendererStub() {
  const originalTarget = new THREE.WebGLRenderTarget(1, 1);
  let target: THREE.WebGLRenderTarget | null = originalTarget;
  const renderer = {
    autoClear: false,
    getRenderTarget: () => target,
    setRenderTarget: vi.fn((next: THREE.WebGLRenderTarget | null) => {
      target = next;
    }),
    render: vi.fn((_scene: THREE.Scene, _camera: THREE.Camera) => {}),
  };
  return { renderer, originalTarget, asRenderer: renderer as unknown as THREE.WebGLRenderer };
}

describe('opaque scene crossfade', () => {
  it('keeps linear-light composition at full opacity and restores renderer state', () => {
    const layer = new SceneCrossfade(),
      scene = new THREE.Scene(),
      camera = new THREE.Camera();
    const { renderer, originalTarget, asRenderer } = rendererStub();
    renderer.render.mockImplementationOnce(() => {
      const target = renderer.getRenderTarget()!;
      expect(target).not.toBe(originalTarget);
      expect(target.texture.type).toBe(THREE.UnsignedByteType);
      expect(target.texture.colorSpace).toBe(THREE.SRGBColorSpace);
      expect(renderer.autoClear).toBe(true);
    });
    layer.render(asRenderer, scene, camera, 1);
    expect(renderer.render).toHaveBeenCalledTimes(2);
    expect(renderer.render.mock.calls[0]).toEqual([scene, camera]);
    expect(renderer.getRenderTarget()).toBe(originalTarget);
    expect(renderer.autoClear).toBe(false);
    layer.destroy();
    originalTarget.dispose();
  });

  it('composes partial opacity and restores state even when rendering fails', () => {
    const layer = new SceneCrossfade(),
      scene = new THREE.Scene(),
      camera = new THREE.Camera();
    const { renderer, originalTarget, asRenderer } = rendererStub();
    layer.render(asRenderer, scene, camera, 0.5);
    expect(renderer.render).toHaveBeenCalledTimes(2);
    expect(renderer.render.mock.calls[0]).toEqual([scene, camera]);
    expect(renderer.getRenderTarget()).toBe(originalTarget);
    expect(renderer.autoClear).toBe(false);
    renderer.render.mockImplementationOnce(() => {
      throw new Error('context lost');
    });
    expect(() => layer.render(asRenderer, scene, camera, 0.5)).toThrow('context lost');
    expect(renderer.getRenderTarget()).toBe(originalTarget);
    expect(renderer.autoClear).toBe(false);
    layer.destroy();
    originalTarget.dispose();
  });
});
