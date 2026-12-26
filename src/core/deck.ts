// Deck + Router: sequences scenes, each with its own gsap timeline (the clock).
// Navigation maps (sceneIdx, step) to a labeled timeline position; deep-linkable
// via the URL hash (#s3.2). Reduced motion collapses tween durations to 0.
import { gsap } from 'gsap';
import type { Scene, SceneCtx } from './types.js';
import { installControls } from './controls.js';
import { Stage } from './stage.js';
import type { StageSize } from './size.js';
import { prefersReducedMotion } from './dom.js';
import { captureScene, type SceneSnapshot } from './transition/snapshot.js';
import { playSceneTransition } from './transition/play.js';
import { holdScene } from './transition/portal.js';
import { installKeyboard } from './keyboard.js';
import { SceneError, type TransitionReport, type ContinuityDecision } from './diagnostics.js';

export interface DeckOptions {
  size?: Partial<StageSize>;
  reduced?: boolean;
  navigation?: boolean;
  buttons?: boolean;
  syncHash?: boolean;
  /** Legacy window event. Disable for embedded or auxiliary decks. */
  globalProgress?: boolean;
  /** Emit User Timing entries for an explicit performance capture. */
  profile?: boolean;
  /** Collect handoff decisions only while an inspector is attached. */
  onTransition?: (report: TransitionReport) => void;
}
export interface DeckPosition {
  scene: number;
  step: number;
}
export interface DeckProgress extends DeckPosition {
  id: string;
  title: string;
  scenes: number;
  steps: number;
}

type SceneRef = Scene | string | number;
type BeatRef<S> = number | (S extends Scene ? NonNullable<S['beatNames']>[number] : string);

export class Deck {
  private readonly stage: Stage;
  private readonly scenes: Scene[];
  private readonly sceneIndices = new Map<string, number>();
  private readonly beatIndices: Map<string, number>[];
  private idx = -1;
  private step = 0;
  private tl: gsap.core.Timeline | null = null;
  private building = false;
  private buildingTarget: DeckPosition | null = null;
  private lastValid: DeckPosition | null = null;
  private failedTarget: DeckPosition | null = null;
  private pendingActivation: DeckPosition | null = null;
  private sceneTransition: ReturnType<typeof playSceneTransition> | null = null;
  private sceneEntryPending = false;
  private sceneHold: ReturnType<typeof holdScene> | null = null;
  private playheadTween: gsap.core.Tween | null = null;
  readonly reduced: boolean;

  private readonly removeControls?: () => void;
  private readonly stageMount: HTMLElement;
  private events = new AbortController();
  private disposed = false;
  private activeScene: Scene | null = null;
  private progressListeners = new Set<(progress: DeckProgress) => void>();
  private playbackRate = 1;
  private playbackPaused = false;

  constructor(
    mount: HTMLElement,
    scenes: readonly Scene[],
    private options: DeckOptions = {},
  ) {
    if (!scenes.length) throw new Error('A deck needs at least one scene');
    this.scenes = scenes.map((scene) => scene.instantiate?.() ?? scene);
    this.beatIndices = this.scenes.map(({ id, steps, beatNames }, index) => {
      if (!id.trim() || this.sceneIndices.has(id))
        throw new Error('Scene identities must be unique and nonempty');
      this.sceneIndices.set(id, index);
      if (!Number.isSafeInteger(steps) || steps < 1 || (beatNames && beatNames.length !== steps))
        throw new Error(`Invalid number of steps in ${id}`);
      const beats = new Map<string, number>();
      for (let i = 0; i < steps; i++) {
        const name = beatNames?.[i] ?? `step${i}`;
        if (!name.trim() || beats.has(name))
          throw new Error(`Invalid beat identity in ${id}: ${name}`);
        beats.set(name, i);
      }
      return beats;
    });
    this.reduced = options.reduced ?? prefersReducedMotion();
    this.stageMount = (mount.querySelector('.stage-mount') as HTMLElement) ?? mount;
    this.stage = new Stage(this.stageMount, this.reduced, options.size);
    if (options.navigation !== false) {
      installKeyboard(this, this.events.signal);
      if (options.syncHash !== false)
        addEventListener(
          'hashchange',
          () => {
            const { s, step } = this.parseHash();
            if (s !== this.idx || step !== this.step) void this.activate(s, step);
          },
          { signal: this.events.signal },
        );
    }
    if (options.buttons !== false) this.removeControls = installControls(mount, this);
    addEventListener('resize', () => this.finishSceneTransition(), { signal: this.events.signal });
    addEventListener('pagehide', () => this.finishSceneTransition(), {
      signal: this.events.signal,
    });
  }

  get position(): DeckPosition {
    return { scene: this.idx, step: this.step };
  }
  get surfaces() {
    return this.stage.ctx();
  }
  get size(): StageSize {
    return this.stage.size;
  }
  get catalog() {
    return this.scenes.map(({ id, title, steps }, index) => ({
      id,
      title,
      steps,
      beatNames: Array.from(this.beatIndices[index].keys()),
    }));
  }
  /** Read the clock without installing any observers or retaining DOM nodes. */
  inspect() {
    return {
      ...this.position,
      id: this.scenes[this.idx]?.id ?? null,
      beat: this.scenes[this.idx]?.beatNames?.[this.step] ?? `step${this.step}`,
      time: this.tl?.time() ?? 0,
      duration: this.tl?.duration() ?? 0,
      labels: { ...this.tl?.labels },
      settled: this.settled,
      building: this.building,
      rate: this.playbackRate,
      paused: this.playbackPaused,
    };
  }
  link<S extends SceneRef>(
    scene?: S,
    beat: BeatRef<NoInfer<S>> = typeof scene === 'object' ? 0 : this.step,
  ): string {
    const at = this.resolvePosition(scene ?? this.idx, beat);
    const url = new URL(location.href);
    url.hash = `s${at.scene}.${at.step}`;
    return url.href;
  }
  private resolvePosition(scene: SceneRef, beat: number | string): DeckPosition {
    if (typeof scene === 'object') scene = scene.id;
    const index = typeof scene === 'string' ? (this.sceneIndices.get(scene) ?? -1) : scene;
    if (!Number.isInteger(index) || index < 0 || index >= this.scenes.length)
      throw new Error(`Unknown scene: ${scene}`);
    const step = typeof beat === 'string' ? (this.beatIndices[index].get(beat) ?? -1) : beat;
    if (!Number.isInteger(step) || step < 0 || step >= this.scenes[index].steps)
      throw new Error(`Unknown beat in ${this.scenes[index].id}: ${beat}`);
    return { scene: index, step };
  }
  private contextError(error: unknown, scene: number, step: number, phase: string): SceneError {
    const authored = error instanceof SceneError ? error : undefined;
    return new SceneError(
      authored?.sceneId ?? this.scenes[scene].id,
      authored?.beat ?? this.scenes[scene].beatNames?.[step] ?? step,
      authored?.phase ?? phase,
      authored?.cause ?? error,
      this.link(scene, step),
    );
  }
  setPlaybackRate(rate: number): void {
    if (!(rate > 0) || !Number.isFinite(rate)) throw new Error('Playback rate must be positive');
    this.playbackRate = rate;
    this.playheadTween?.timeScale(rate);
    this.sceneTransition?.playback(rate, this.playbackPaused);
  }
  pause(): void {
    this.playbackPaused = true;
    this.playheadTween?.pause();
    this.sceneTransition?.playback(this.playbackRate, true);
  }
  resume(): void {
    this.playbackPaused = false;
    this.playheadTween?.resume();
    this.sceneTransition?.playback(this.playbackRate, false);
  }
  /** Rebuild and replay forward: callbacks are not reversible. */
  async seekTime(seconds: number): Promise<void> {
    if (!Number.isFinite(seconds)) throw new Error('Invalid timeline time');
    if (this.disposed || this.idx < 0 || this.building) return;
    const index = this.idx;
    this.finishSceneTransition();
    this.preserveScene();
    try {
      await this.buildScene(index);
      if (this.disposed || !this.tl) return;
      // Seek callbacks measure effective ink opacity. Restore it under the
      // frozen board before running those synchronous callbacks.
      this.sceneHold?.reveal();
      const time = Math.max(0, Math.min(this.tl.duration(), seconds));
      try {
        this.tl.pause().time(0, true).time(time, false);
      } catch (error) {
        throw this.contextError(error, index, this.step, 'seek');
      }
      this.step = 0;
      for (let i = 1; i < this.scenes[index].steps; i++)
        if (this.tl.labels[`step${i}`] <= time + 1e-8) this.step = i;
      this.lastValid = { scene: index, step: this.step };
      this.failedTarget = null;
    } finally {
      this.releaseSceneHold();
      this.stageMount.dataset.transitioning = 'false';
    }
    this.syncHash();
    this.emitProgress();
    const pending = this.pendingActivation;
    this.pendingActivation = null;
    if (pending) await this.activate(pending.scene, pending.step);
  }
  async replay(): Promise<void> {
    if (this.idx < 0 || this.building) return;
    const { scene, step } = this.position;
    if (!step) {
      await this.seekTime(0);
      if (this.idx !== scene || this.disposed) return;
      this.resume();
      this.seekToStep(true);
      return;
    }
    await this.seekTime(this.tl?.labels[`step${step - 1}`] ?? 0);
    if (this.idx !== scene || this.disposed) return;
    this.resume();
    await this.activate(scene, step);
  }
  onProgress(listener: (progress: DeckProgress) => void): () => void {
    this.progressListeners.add(listener);
    return () => {
      this.progressListeners.delete(listener);
    };
  }
  get settled(): boolean {
    return !this.building && !this.playheadTween && !this.sceneTransition;
  }
  async whenSettled(): Promise<void> {
    while (!this.settled)
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
  async goTo<S extends SceneRef>(scene: S, step: BeatRef<NoInfer<S>> = 0): Promise<void> {
    const at = this.resolvePosition(scene, step);
    await this.activate(at.scene, at.step);
    await this.whenSettled();
  }
  destroy(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.events.abort();
    this.playheadTween?.kill();
    this.playheadTween = null;
    this.finishSceneTransition();
    this.releaseSceneHold();
    this.pendingActivation = null;
    this.buildingTarget = null;
    this.building = false;
    this.tl?.kill();
    try {
      this.teardownScene();
    } finally {
      this.stage.destroy();
      this.progressListeners.clear();
      this.removeControls?.();
    }
  }

  async start(): Promise<void> {
    const { s, step } = this.parseHash();
    await this.activate(s, step);
  }

  private async activate(sceneIdx: number, step = 0): Promise<void> {
    if (this.disposed) return;
    sceneIdx = Math.max(0, Math.min(this.scenes.length - 1, sceneIdx));
    const targetStep = Math.max(0, Math.min(this.scenes[sceneIdx].steps - 1, step));
    if (this.building) {
      // Keep the latest intended destination when keys arrive during a build.
      this.pendingActivation = { scene: sceneIdx, step: targetStep };
      return;
    }
    const targetLabel = this.tl?.labels[`step${targetStep}`];
    const atTargetLabel =
      this.tl != null &&
      targetLabel != null &&
      Math.abs(this.tl.time() - targetLabel) <= 1e-6 &&
      this.settled;
    if (sceneIdx === this.idx && targetStep === this.step && atTargetLabel) return;
    this.finishSceneTransition();
    const previousScene = this.idx;
    const changesScene = previousScene >= 0 && sceneIdx !== previousScene;
    // Rebuild the scene's timeline when the scene changes, or when moving
    // BACKWARD / jumping within a scene (including returning to a stop after scrubbing past it).
    // GSAP callbacks and array-swap state are forward-only (they don't revert on a reverse seek),
    // so the robust way to reach an earlier time is a fresh build replayed forward to it.
    const animate =
      sceneIdx === this.idx &&
      targetStep === this.step + 1 &&
      (this.tl == null || targetLabel == null || this.tl.time() <= targetLabel + 1e-6);
    const needRebuild = !animate;
    // Repeated next presses finish the current beat before starting the next.
    // Never accelerate several camera operations into one transition.
    if (this.playheadTween) {
      this.playheadTween.kill();
      this.playheadTween = null;
      this.tl?.time(this.tl.labels[`step${this.step}`], false);
    }
    const snapshot =
      changesScene && !this.reduced
        ? this.measure('capture', previousScene, () =>
            captureScene(this.stage.svg, this.stage.dom, Math.abs(sceneIdx - previousScene) === 1),
          )
        : null;
    if (needRebuild) {
      this.preserveScene(snapshot ?? undefined);
      this.buildingTarget = { scene: sceneIdx, step: targetStep };
      try {
        await this.buildScene(sceneIdx, targetStep);
      } catch (error) {
        this.releaseSceneHold();
        this.stageMount.dataset.transitioning = 'false';
        throw error;
      } finally {
        this.buildingTarget = null;
      }
    }
    if (this.disposed) {
      this.releaseSceneHold();
      return;
    }
    this.step = targetStep;
    const { entryFrom } = this.scenes[sceneIdx];
    const arrives =
      entryFrom === '*'
        ? sceneIdx !== previousScene && !this.reduced
        : !!snapshot &&
          sceneIdx === previousScene + 1 &&
          entryFrom === this.scenes[previousScene].id;
    const playEntry =
      arrives && !this.pendingActivation && targetStep === 0 && (this.tl?.labels.step0 ?? 0) > 0;
    this.sceneHold?.reveal();
    try {
      this.measure('seek', sceneIdx, () => {
        if (playEntry) this.tl!.pause().time(0, true);
        else this.seekToStep(animate);
      });
    } catch (error) {
      this.failedTarget = { scene: sceneIdx, step: targetStep };
      this.releaseSceneHold();
      this.stageMount.dataset.transitioning = 'false';
      throw this.contextError(error, sceneIdx, targetStep, 'seek');
    }
    this.failedTarget = null;
    this.lastValid = { scene: sceneIdx, step: targetStep };
    // The held board stays above the new layers until the transition owns
    // their pixels. Seeking and handoff measurement complete in this task.
    this.syncHash();
    this.emitProgress();
    if (snapshot && !this.pendingActivation) {
      // A chapter jump changes context; it must not imply a causal object handoff.
      if (Math.abs(sceneIdx - previousScene) !== 1) snapshot.anchors.clear();
      const decisions: ContinuityDecision[] | undefined = this.options.onTransition
        ? []
        : undefined;
      const transition = this.measure('handoff', sceneIdx, () =>
        playSceneTransition(
          snapshot,
          this.stage.svg,
          this.stage.dom,
          this.stageMount,
          Math.sign(sceneIdx - previousScene),
          decisions ? (decision) => decisions.push(decision) : undefined,
          this.scenes[sceneIdx].transition,
        ),
      );
      if (decisions)
        this.options.onTransition?.({
          from: this.scenes[previousScene].id,
          to: this.scenes[sceneIdx].id,
          decisions,
        });
      if (transition.duration <= 0) {
        if (playEntry) this.seekToStep(true);
      } else {
        this.sceneTransition = transition;
        this.sceneEntryPending = playEntry;
        if (this.playbackRate !== 1 || this.playbackPaused)
          transition.playback(this.playbackRate, this.playbackPaused);
        this.stageMount.dataset.transitioning = 'true';
        transition.finished.then(() => {
          if (this.sceneTransition !== transition) return;
          this.sceneTransition = null;
          this.sceneEntryPending = false;
          if (playEntry) this.seekToStep(true);
          else this.stageMount.dataset.transitioning = 'false';
        });
      }
    } else if (playEntry) this.seekToStep(true);
    this.releaseSceneHold();
    const pending = this.pendingActivation;
    this.pendingActivation = null;
    if (pending) await this.activate(pending.scene, pending.step);
  }

  private finishSceneTransition(): void {
    const transition = this.sceneTransition;
    const finishEntry = this.sceneEntryPending;
    this.sceneEntryPending = false;
    this.sceneTransition = null;
    if (!transition) return;
    transition.finish();
    if (finishEntry && !this.disposed) this.seekToStep(false);
    this.stageMount.dataset.transitioning = 'false';
  }

  private preserveScene(snapshot?: SceneSnapshot): void {
    if (this.sceneHold || this.idx < 0) return;
    this.sceneHold = holdScene(
      snapshot ?? captureScene(this.stage.svg, this.stage.dom, false),
      this.stage.svg,
      this.stage.dom,
      this.stage.canvas,
      this.stageMount,
    );
    this.stageMount.dataset.transitioning = 'true';
  }
  private releaseSceneHold(): void {
    this.sceneHold?.remove();
    this.sceneHold = null;
  }

  private intendedPosition(): DeckPosition {
    return this.pendingActivation ?? this.buildingTarget ?? { scene: this.idx, step: this.step };
  }

  private recordPhase(name: string, start: number, scene: number, step = this.step): void {
    if (this.options.profile)
      performance.measure(`explanim:${name}`, {
        start,
        detail: { scene: this.scenes[scene]?.id, step },
      });
  }
  private measure<T>(name: string, scene: number, work: () => T): T {
    if (!this.options.profile) return work();
    const start = performance.now();
    try {
      return work();
    } finally {
      this.recordPhase(name, start, scene);
    }
  }

  private async buildScene(sceneIdx: number, targetStep = 0): Promise<void> {
    const started = this.options.profile ? performance.now() : 0;
    this.building = true;
    this.playheadTween?.kill();
    this.playheadTween = null;
    this.tl?.kill();
    const scene = this.scenes[sceneIdx];
    let ctx: SceneCtx | undefined;
    try {
      this.teardownScene();
      this.stage.clear();
      this.tl = gsap.timeline({ paused: true });
      this.activeScene = scene;
      ctx = {
        tl: this.tl,
        stage: this.stage.ctx(),
        reduced: this.reduced,
        navigate: (scene, beat) => this.goTo(scene, beat),
      };
      await scene.build(ctx);
      if (this.disposed) {
        ctx.tl.kill();
        this.stage.clear();
        return;
      }
      this.idx = sceneIdx;
    } catch (error) {
      ctx?.tl.kill();
      try {
        if (this.activeScene === scene) this.teardownScene();
      } catch (cleanupError) {
        throw new AggregateError([error, cleanupError], `Could not build scene ${scene.id}`);
      } finally {
        this.stage.clear();
        this.idx = -1;
        this.failedTarget = { scene: sceneIdx, step: targetStep };
        this.pendingActivation = null;
        this.releaseSceneHold();
        this.stageMount.dataset.transitioning = 'false';
      }
      throw this.contextError(error, sceneIdx, targetStep, 'build');
    } finally {
      this.building = false;
      this.recordPhase('build', started, sceneIdx, targetStep);
    }
  }

  private teardownScene(): void {
    const scene = this.activeScene;
    this.activeScene = null;
    scene?.teardown?.();
  }

  private seekToStep(animate: boolean): void {
    if (!this.tl) return;
    this.playheadTween?.kill();
    const at = (this.tl.labels as Record<string, number>)[`step${this.step}`];
    const target = at != null ? at : this.tl.duration();
    // Always play FORWARD to the target (from 0 after a rebuild), so every
    // callback fires in order. The playhead is linear: individual scene tweens
    // own their easing and duration, including pauses between cause and result.
    if (animate && !this.reduced) {
      this.stageMount.dataset.transitioning = 'true';
      this.playheadTween = this.tl.tweenTo(target, {
        duration: Math.max(0.001, target - this.tl.time()),
        ease: 'none',
        onComplete: () => {
          this.playheadTween = null;
          this.stageMount.dataset.transitioning = 'false';
        },
      });
      if (this.playbackRate !== 1) this.playheadTween.timeScale(this.playbackRate);
      if (this.playbackPaused) this.playheadTween.pause();
    } else {
      // Instant, synchronous render at the target time. Setting .time() forces
      // GSAP to compute every child tween AT target (completing intros) and to
      // fire intervening callbacks. A 0-duration tweenTo does not: it
      // needs a ticker pass and can freeze `from()` intros mid-flight.
      this.tl.pause();
      // A fresh build already starts at zero. Adjacent instant steps must
      // continue from the existing playhead: replaying earlier callbacks can
      // consume a measurement or mutate an array twice. Backward/jump seeks
      // are handled by activate()'s rebuild-and-forward-replay path.
      this.tl.time(target, false);
      this.playheadTween = null;
      this.stageMount.dataset.transitioning = 'false';
    }
  }

  /** Retry building the scene that last failed to load, if any. */
  async retry(): Promise<void> {
    if (!this.failedTarget) return;
    const { scene, step } = this.failedTarget;
    await this.activate(scene, step);
    await this.whenSettled();
  }
  next(): void {
    const at = this.intendedPosition();
    if (at.scene < 0) {
      const anchor = this.failedTarget?.scene ?? this.lastValid?.scene ?? -1;
      if (anchor + 1 < this.scenes.length) void this.activate(anchor + 1, 0);
      return;
    }
    const scene = this.scenes[at.scene];
    if (!scene) return;
    if (at.step < scene.steps - 1) void this.activate(at.scene, at.step + 1);
    else if (at.scene < this.scenes.length - 1) void this.activate(at.scene + 1, 0);
  }
  prev(): void {
    const at = this.intendedPosition();
    if (at.scene < 0) {
      if (this.lastValid) void this.activate(this.lastValid.scene, this.lastValid.step);
      return;
    }
    if (at.step > 0) void this.activate(at.scene, at.step - 1);
    else if (at.scene > 0) void this.activate(at.scene - 1, this.scenes[at.scene - 1].steps - 1);
  }
  nextScene(): void {
    const at = this.intendedPosition();
    if (at.scene < 0) {
      const anchor = this.failedTarget?.scene ?? this.lastValid?.scene ?? -1;
      if (anchor + 1 < this.scenes.length) void this.activate(anchor + 1, 0);
      return;
    }
    if (at.scene < this.scenes.length - 1) void this.activate(at.scene + 1, 0);
  }
  prevScene(): void {
    const at = this.intendedPosition();
    if (at.scene < 0) {
      if (this.lastValid) void this.activate(this.lastValid.scene, this.lastValid.step);
      return;
    }
    if (at.scene > 0) void this.activate(at.scene - 1, 0);
  }
  first(): void {
    this.activate(0, 0);
  }
  last(): void {
    this.activate(this.scenes.length - 1, 0);
  }

  private parseHash(): { s: number; step: number } {
    if (this.options.syncHash === false) return { s: 0, step: 0 };
    const m = /#s(\d+)(?:\.(\d+))?/.exec(location.hash);
    return { s: m ? +m[1] : 0, step: m && m[2] ? +m[2] : 0 };
  }
  private syncHash(): void {
    if (this.options.syncHash === false) return;
    const h = `#s${this.idx}.${this.step}`;
    if (location.hash !== h) history.replaceState(null, '', h);
  }
  private emitProgress(): void {
    const detail: DeckProgress = {
      scene: this.idx,
      id: this.scenes[this.idx].id,
      step: this.step,
      title: this.scenes[this.idx].title,
      scenes: this.scenes.length,
      steps: this.scenes[this.idx].steps,
    };
    for (const listener of this.progressListeners) listener(detail);
    if (this.options.globalProgress !== false)
      dispatchEvent(new CustomEvent('deck:progress', { detail }));
  }
}
