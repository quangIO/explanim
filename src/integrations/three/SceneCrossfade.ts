import * as THREE from 'three';

/** Fade the composed image, not each overlapping surface. Translucent scene
 * materials otherwise expose back faces and change self-occlusion on exit. */
export class SceneCrossfade {
  // sRGB storage retains dark gradients with half the bandwidth of RGBA16F.
  // The GPU decodes before blending and encodes on storage, so additive glow
  // still composes in linear light. A linear RGBA8 target would visibly band.
  private readonly target = new THREE.WebGLRenderTarget(1, 1, {
    samples: 4,
    type: THREE.UnsignedByteType,
    colorSpace: THREE.SRGBColorSpace,
  });
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2);
  private readonly geometry = new THREE.PlaneGeometry(2, 2);
  private readonly material = new THREE.MeshBasicMaterial({
    map: this.target.texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    dithering: true,
  });

  constructor() {
    // This layer fades an opaque scene. Scene-material alpha must never change
    // the opacity of the composed image.
    this.material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        '#include <map_fragment>\ndiffuseColor.a = opacity;',
      );
    };
    this.camera.position.z = 1;
    this.scene.add(new THREE.Mesh(this.geometry, this.material));
  }

  resize(width: number, height: number, pixelRatio: number): void {
    this.target.setSize(Math.round(width * pixelRatio), Math.round(height * pixelRatio));
  }

  render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    opacity: number,
  ): void {
    const previousTarget = renderer.getRenderTarget(),
      previousAutoClear = renderer.autoClear;
    try {
      renderer.setRenderTarget(this.target);
      renderer.autoClear = true;
      renderer.render(scene, camera);
      renderer.setRenderTarget(previousTarget);
      renderer.autoClear = false;
      this.material.opacity = opacity;
      // Keep the shader's transparent/opaque define stable across still-frame
      // entry, animated exit, and replay. Only the fixed-function blend changes.
      this.material.blending = opacity < 1 ? THREE.NormalBlending : THREE.NoBlending;
      renderer.render(this.scene, this.camera);
    } finally {
      renderer.setRenderTarget(previousTarget);
      renderer.autoClear = previousAutoClear;
    }
  }

  destroy(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.target.dispose();
    this.scene.clear();
  }
}
