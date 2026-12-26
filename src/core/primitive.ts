// Base class implementing the reduced-motion-aware set/to/reset discipline so
// every primitive gets scrub-safe replay for free. Subclasses implement render()
// (apply current state to their surface) and declare their surface + state shape.
import { gsap } from 'gsap';
import type { Camera, MountCtx, Primitive, Surface } from './types.js';

export abstract class BasePrimitive<Cfg, State extends object> implements Primitive<Cfg, State> {
  abstract readonly surface: Surface;
  protected ctx!: MountCtx;
  protected cfg!: Cfg;
  protected state!: State;
  private mountState!: State;
  private proxy!: State;
  private mounted = false;
  private tweens = new Set<gsap.core.Tween>();
  private stopCamera?: () => void;

  mount(ctx: MountCtx, cfg: Cfg): this {
    if (this.mounted) this.destroy();
    this.ctx = ctx;
    this.cfg = cfg;
    this.state = this.initial(cfg);
    this.mountState = { ...this.state };
    this.proxy = { ...this.state };
    this.mounted = true;
    try {
      this.build();
      this.render();
      this.stopCamera = ctx.onCamera?.((cam) => this.project(cam));
    } catch (error) {
      this.destroy();
      throw error;
    }
    return this;
  }

  /** Instant state change (no tween). */
  set(next: Partial<State>): void {
    this.assertMounted();
    Object.assign(this.state, next);
    Object.assign(this.proxy, next);
    this.render();
  }

  /**
   * Tween numeric fields of state toward `next`; render on each update.
   * Non-numeric fields (arrays/objects/strings/booleans) can't be interpolated,
   * so they are assigned immediately at tween start. GSAP would otherwise
   * corrupt them (e.g. an array becoming NaN, crashing render()).
   */
  to(next: Partial<State>, opts: gsap.TweenVars = {}): gsap.core.Tween {
    this.assertMounted();
    const numeric: Record<string, number> = {};
    const immediate: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(next)) {
      if (typeof v === 'number') numeric[k] = v;
      else immediate[k] = v;
    }
    const applyImmediate = (): void => {
      if (Object.keys(immediate).length) {
        Object.assign(this.state, immediate);
        Object.assign(this.proxy, immediate);
      }
    };
    const primitive = this;
    const tween = gsap.to(this.proxy as object, {
      // Zero-duration tweens must wait for their scene timeline as well.
      ease: 'power2.inOut',
      ...opts,
      ...numeric,
      immediateRender: false,
      duration: this.ctx.reduced ? 0 : (opts.duration ?? 0.6),
      onStart: function () {
        if (!primitive.mounted) return;
        applyImmediate();
        primitive.commit();
        opts.onStart?.apply(opts.callbackScope ?? this, opts.onStartParams ?? []);
      },
      onUpdate: function () {
        if (!primitive.mounted) return;
        primitive.commit();
        opts.onUpdate?.apply(opts.callbackScope ?? this, opts.onUpdateParams ?? []);
      },
      onComplete: function () {
        if (!primitive.mounted) return;
        applyImmediate();
        primitive.commit();
        opts.onComplete?.apply(opts.callbackScope ?? this, opts.onCompleteParams ?? []);
      },
    });
    this.tweens.add(tween);
    return tween;
  }

  private assertMounted(): void {
    if (!this.mounted) throw new Error('Primitive is not mounted');
  }

  private commit(): void {
    Object.assign(this.state, this.proxy);
    this.render();
  }

  project(_cam: Camera): void {
    /* optional; overridden by camera-aware primitives */
  }

  reset(): void {
    this.assertMounted();
    Object.assign(this.state, this.mountState);
    Object.assign(this.proxy, this.mountState);
    this.render();
  }

  destroy(): void {
    this.mounted = false;
    this.stopCamera?.();
    this.stopCamera = undefined;
    for (const tween of this.tweens) tween.kill();
    this.tweens.clear();
    // Subclasses call super.destroy() before removing their own nodes.
  }

  // --- subclass hooks ---
  protected abstract initial(cfg: Cfg): State; // starting state from cfg
  protected abstract build(): void; // create DOM/SVG nodes once
  protected abstract render(): void; // apply this.state to the surface
}
