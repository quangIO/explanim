import { gsap } from 'gsap';
import { Stage } from '../core/stage.js';
import { resolveStageSize, type StageSize } from '../core/size.js';
import type { Scene, SceneTransitionKind, Subtitles } from '../core/types.js';
import type { ContinuityDecision, TransitionReport } from '../core/diagnostics.js';
import { captureScene, type SceneSnapshot } from '../core/transition/snapshot.js';
import { playSceneTransition } from '../core/transition/play.js';
import { loadStageFonts } from './fonts.js';

export interface RenderTiming {
  scene?: string;
  /** When rendering a single `scene`, also capture the transition arriving from the prior scene. */
  leadIn?: boolean;
  /** Explicit preceding scene ID when rendering a filtered or reordered subset. */
  priorScene?: string;
  fps: number;
  hold?: number;
  transitions: boolean;
}

export interface SceneCatalogEntry {
  readonly id: string;
  readonly title: string;
  readonly chapter?: string;
}

interface BeatRef {
  scene: string;
  beat: string;
}

/** Repeat this frame a fixed number of times or until the current cues have been read.
 * `{ repeat }` extends the already-captured previous frame when no timeline animation is active. */
export type RenderEvent =
  | number
  | 'auto'
  | { repeat: number | 'auto' }
  | { subtitles: Subtitles }
  | { transition: TransitionReport }
  | { begin: BeatRef }
  | { stop: BeatRef & { motionSec: number } };

export interface Renderer {
  size: StageSize;
  scenes: readonly string[];
  catalog: readonly SceneCatalogEntry[];
  frames(timing: RenderTiming): AsyncGenerator<RenderEvent, void>;
  /** Compute a SHA-256 content digest for `timing` without taking screenshots. */
  digest(timing: RenderTiming): Promise<string | null>;
}

export type RenderWindow = Window & { __explanimRender?: Renderer };

export type ActiveRange = readonly [start: number, end: number];
const EPS = 1e-6;

/** Collect time intervals where any tween or callback in `timeline` can change the stage. */
export function activeRanges(timeline: gsap.core.Timeline): ActiveRange[] {
  if (typeof timeline.vars?.onUpdate === 'function' || timeline.reversed()) return [[0, Infinity]];
  const ranges: ActiveRange[] = [];
  const walk = (item: gsap.core.Animation, offset: number, scale: number) => {
    const start = offset + item.startTime() / scale;
    const ts = item.timeScale();
    if (!Number.isFinite(ts) || ts <= 0 || item.repeat() < 0) {
      ranges.push([start, Infinity]);
      return;
    }
    const rawEnd = item.endTime(true);
    if (!Number.isFinite(rawEnd)) {
      ranges.push([start, Infinity]);
      return;
    }
    const end = Math.max(start, offset + rawEnd / scale);
    if ('getChildren' in item && typeof item.getChildren === 'function') {
      const group = item as gsap.core.Timeline;
      if (group.repeat() === 0 && !group.reversed() && typeof group.vars?.onUpdate !== 'function') {
        if (typeof group.vars?.onStart === 'function') ranges.push([start, start]);
        if (typeof group.vars?.onComplete === 'function') ranges.push([end, end]);
        const inner = scale * ts;
        for (const child of group.getChildren(false, true, true)) walk(child, start, inner);
        return;
      }
    }
    ranges.push([start, end]);
  };
  for (const child of timeline.getChildren(false, true, true)) walk(child, 0, 1);
  return ranges;
}

/** True when any active range overlaps `[prev, next]` (within rounding tolerance). */
export const hasActivity = (ranges: readonly ActiveRange[], prev: number, next: number): boolean =>
  ranges.some(([start, end]) => next >= start - EPS && prev < end + EPS);

const transitionKind = (scene: Scene): SceneTransitionKind =>
  typeof scene.transition === 'string' ? scene.transition : (scene.transition?.kind ?? 'auto');

function* sample(
  seconds: number,
  hold: number | undefined,
  fps: number,
  paint: (progress: number) => void,
) {
  const count = Math.round(seconds * fps);
  if (!Number.isSafeInteger(count) || count < 0) throw new Error('Invalid video interval');
  // Count back from the label so the router's subframe gaps do not stretch a move.
  for (let remaining = count - 1; remaining > 0; remaining--) {
    paint(1 - remaining / (seconds * fps));
    yield 1;
  }
  // Paint first so even a callback-only beat can supply the text for its own pause.
  paint(1);
  if (hold === undefined) {
    yield 'auto';
  } else {
    const still = Math.round(hold * fps);
    if (!Number.isSafeInteger(still) || still < 0) throw new Error('Invalid video hold');
    if (count || still) yield (count ? 1 : 0) + still;
  }
}

const XLINK_NS = 'http://www.w3.org/1999/xlink';

function svgImageHref(image: SVGImageElement): string {
  return (
    image.getAttribute('href') ??
    image.getAttributeNS(XLINK_NS, 'href') ??
    image.href?.baseVal ??
    ''
  ).trim();
}

function recordImageAssets(container: ParentNode | null, assets?: Set<string>) {
  if (!container || !assets) return;
  for (const img of container.querySelectorAll('img')) {
    const raw = (img.currentSrc || img.getAttribute('src') || '').trim();
    if (!raw || raw.startsWith('#') || raw.startsWith('data:')) continue;
    try {
      assets.add(new URL(raw, location.href).href);
    } catch {
      assets.add(raw);
    }
  }
  for (const img of container.querySelectorAll<SVGImageElement>('image')) {
    const raw = svgImageHref(img);
    if (!raw || raw.startsWith('#') || raw.startsWith('data:')) continue;
    try {
      assets.add(new URL(raw, location.href).href);
    } catch {
      assets.add(raw);
    }
  }
}

async function decodeSvgImage(image: SVGImageElement, sceneId: string): Promise<void> {
  const raw = svgImageHref(image);
  if (!raw || raw.startsWith('#')) return;
  const resolved = new URL(raw, location.href).href;
  const probe = new Image();
  const cross = image.getAttribute('crossorigin');
  if (cross !== null) probe.crossOrigin = cross;
  probe.src = resolved;
  try {
    await probe.decode();
  } catch (error) {
    throw new Error(`Failed to load SVG image in scene "${sceneId}": ${raw}`, { cause: error });
  }
}

async function ready(root: HTMLElement, sceneId: string, assets?: Set<string>) {
  const htmlImages = Array.from(root.querySelectorAll('img'));
  await Promise.all(
    htmlImages.map(async (image) => {
      const raw = (image.currentSrc || image.getAttribute('src') || image.src || '').trim();
      if (!raw) return;
      try {
        await image.decode();
      } catch (error) {
        throw new Error(`Failed to load image in scene "${sceneId}": ${raw}`, { cause: error });
      }
      if (!image.complete || image.naturalWidth === 0) {
        throw new Error(`Failed to load image in scene "${sceneId}": ${raw}`);
      }
    }),
  );
  const svgImages = Array.from(root.querySelectorAll<SVGImageElement>('image'));
  if (svgImages.length) {
    await Promise.all(svgImages.map((image) => decodeSvgImage(image, sceneId)));
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  }
  recordImageAssets(root, assets);
  // Force layout so newly inserted text starts loading its fonts before we measure a handoff.
  root.getBoundingClientRect();
  await document.fonts.ready;
}

async function mountExportVideo(dom: HTMLElement, src: string, start: number) {
  const video = document.createElement('video');
  video.src = src;
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.crossOrigin = 'anonymous';
  video.style.cssText =
    'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:var(--bg,#000);';
  dom.append(video);
  await new Promise<void>((resolve, reject) => {
    if (video.readyState >= 1) {
      resolve();
      return;
    }
    const done = () => {
      cleanup();
      resolve();
    };
    const fail = () => {
      cleanup();
      reject(new Error(`Could not load video source: ${src}`));
    };
    const cleanup = () => {
      video.removeEventListener('loadedmetadata', done);
      video.removeEventListener('error', fail);
    };
    video.addEventListener('loadedmetadata', done, { once: true });
    video.addEventListener('error', fail, { once: true });
  });
  await seekVideo(video, start);
  return video;
}

async function seekVideo(video: HTMLVideoElement, time: number): Promise<void> {
  const clamped = Number.isFinite(video.duration)
    ? Math.max(0, Math.min(video.duration, time))
    : Math.max(0, time);
  if (Math.abs(video.currentTime - clamped) < 1e-4 && video.readyState >= 2) return;
  await new Promise<void>((resolve, reject) => {
    const done = () => {
      cleanup();
      resolve();
    };
    const fail = () => {
      cleanup();
      reject(new Error(`Failed to seek video to ${clamped.toFixed(3)}s`));
    };
    const cleanup = () => {
      video.removeEventListener('seeked', done);
      video.removeEventListener('error', fail);
    };
    video.addEventListener('seeked', done, { once: true });
    video.addEventListener('error', fail, { once: true });
    video.currentTime = clamped;
  });
}

function collectStyles(): string {
  const parts: string[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      for (const rule of Array.from(sheet.cssRules)) parts.push(rule.cssText);
    } catch {
      if (sheet.href) parts.push(`@import "${sheet.href}";`);
    }
  }
  return parts.join('\n');
}

function snapshotCanvasState(root: HTMLElement): string {
  const canvases = root.querySelectorAll<HTMLCanvasElement>('canvas[data-canvas-active="true"]');
  if (!canvases.length) return '';
  const parts: string[] = [];
  for (const canvas of canvases) {
    try {
      parts.push(`${canvas.width}x${canvas.height}:${canvas.toDataURL('image/png')}`);
    } catch {
      parts.push(`${canvas.width}x${canvas.height}:tainted`);
    }
  }
  return parts.join('|');
}

const toHex = (buffer: ArrayBuffer) =>
  Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');

async function sha256Hex(chunks: readonly string[]): Promise<string> {
  const encoder = new TextEncoder();
  const encoded = chunks.map((chunk) => encoder.encode(chunk));
  const total = encoded.reduce((sum, item) => sum + item.byteLength, 0);
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const item of encoded) {
    merged.set(item, offset);
    offset += item.byteLength;
  }
  return toHex(await crypto.subtle.digest('SHA-256', merged));
}

function assertExportableVideo(scene: Scene): void {
  if (scene.video && scene.video.source.type !== 'file') {
    throw new Error(
      `Cannot export embedded ${scene.video.source.type} video in ${scene.id}. Use a local file video source ({ type: 'file', src }) instead.`,
    );
  }
}

/** Only loaded for ?view=render. Each scene builds once, then advances strictly forward. */
export function mountRenderer(
  host: HTMLElement,
  scenes: readonly Scene[],
  size?: Partial<StageSize>,
) {
  const dimensions = resolveStageSize(size);
  const root = host.querySelector<HTMLElement>('.stage-mount') ?? host;
  const catalog: readonly SceneCatalogEntry[] = Object.freeze(
    scenes.map((scene) => ({ id: scene.id, title: scene.title, chapter: scene.chapter })),
  );

  async function* runFrames(
    { scene: id, leadIn = false, priorScene, fps, hold, transitions }: RenderTiming,
    assets?: Set<string>,
  ): AsyncGenerator<RenderEvent, void> {
    if (new Set(scenes.map((scene) => scene.id)).size !== scenes.length)
      throw new Error('Video scene identities must be unique');
    const selected = id === undefined ? scenes : scenes.filter((scene) => scene.id === id);
    if (!selected.length) throw new Error(id === undefined ? 'Empty deck' : `Unknown scene ${id}`);
    const needPrior =
      id !== undefined && leadIn && transitions && transitionKind(selected[0]) !== 'cut';
    let prior: Scene | undefined;
    if (needPrior) {
      if (priorScene !== undefined) {
        prior = scenes.find((s) => s.id === priorScene);
        if (!prior) throw new Error(`Unknown prior scene ${priorScene}`);
      } else {
        const priorIndex = scenes.findIndex((s) => s.id === id) - 1;
        if (priorIndex >= 0) prior = scenes[priorIndex];
      }
    }
    for (const candidate of [...(prior ? [prior] : []), ...selected])
      assertExportableVideo(candidate);
    const scale = Math.min(innerWidth / dimensions.width, innerHeight / dimensions.height);
    root.style.setProperty('--fit', String(scale));
    await loadStageFonts(root);
    let previous: { id: string; board: SceneSnapshot } | undefined;

    if (prior) {
      const prevScene = prior.instantiate?.() ?? prior;
      const prevStage = new Stage(root, false, dimensions);
      const prevTl = gsap.timeline({ paused: true });
      try {
        await prevScene.build({
          tl: prevTl,
          stage: prevStage.ctx(),
          reduced: false,
          onSubtitles: () => {},
        });
        if (!prevTl.paused()) throw new Error('Leave the scene timeline paused during setup');
        if (prevScene.video?.source.type === 'file') {
          const start = Math.max(0, prevScene.video.startSeconds ?? 0);
          const video = await mountExportVideo(prevStage.dom, prevScene.video.source.src, start);
          const explicit = prevScene.holds?.[0] ?? hold;
          const end =
            explicit !== undefined
              ? start + explicit
              : Number.isFinite(video.duration)
                ? video.duration
                : start;
          await seekVideo(video, end);
        } else {
          await ready(root, prevScene.id, assets);
          for (let i = 0; i < prevScene.steps; i++) {
            const to = prevTl.labels[`step${i}`];
            if (!Number.isFinite(to)) throw new Error(`Missing or out-of-order label step${i}`);
            prevTl.time(to, false);
          }
          await ready(root, prevScene.id, assets);
        }
        previous = { id: prevScene.id, board: captureScene(prevStage.svg, prevStage.dom) };
      } finally {
        prevTl.kill();
        try {
          prevScene.teardown?.();
        } finally {
          prevStage.destroy();
        }
      }
    }

    for (const [index, definition] of selected.entries()) {
      const scene = definition.instantiate?.() ?? definition;
      const stage = new Stage(root, false, dimensions);
      const tl = gsap.timeline({ paused: true });
      // Follow actual beat callbacks, including beats inside a grouped presenter stop.
      let pending: Subtitles | undefined = false;
      const onSubtitles = (value: Subtitles) => {
        pending = value;
      };
      try {
        await scene.build({
          tl,
          stage: stage.ctx(),
          reduced: false,
          onSubtitles,
        });
        if (!tl.paused()) throw new Error('Leave the scene timeline paused during setup');

        if (scene.video?.source.type === 'file') {
          const start = Math.max(0, scene.video.startSeconds ?? 0);
          const video = await mountExportVideo(stage.dom, scene.video.source.src, start);
          if (previous) {
            yield { subtitles: false };
            const decisions: ContinuityDecision[] = [];
            const handoff = playSceneTransition(
              previous.board,
              stage.svg,
              stage.dom,
              root,
              1,
              (d) => decisions.push(d),
              scene.transition,
            );
            yield { transition: { from: previous.id, to: scene.id, decisions } };
            previous = undefined;
            try {
              if (handoff.duration > 0) yield* sample(handoff.duration, 0, fps, handoff.sample);
            } finally {
              handoff.finish();
            }
          }
          const explicit = scene.holds?.[0] ?? hold;
          const span =
            explicit !== undefined
              ? explicit
              : Number.isFinite(video.duration)
                ? Math.max(0, video.duration - start)
                : 0;
          const count = Math.max(1, Math.round(span * fps));
          const beat = scene.beatNames?.[0] ?? 'watch';
          yield { begin: { scene: scene.id, beat } };
          yield { subtitles: false };
          for (let f = 0; f < count; f++) {
            await seekVideo(video, start + f / fps);
            yield 1;
          }
          yield { stop: { scene: scene.id, beat, motionSec: span } };
          if (transitions && index < selected.length - 1)
            previous = { id: scene.id, board: captureScene(stage.svg, stage.dom) };
          continue;
        }

        await ready(root, scene.id, assets);
        if (previous) {
          yield { subtitles: false };
          const decisions: ContinuityDecision[] = [];
          const handoff = playSceneTransition(
            previous.board,
            stage.svg,
            stage.dom,
            root,
            1,
            (d) => decisions.push(d),
            scene.transition,
          );
          yield { transition: { from: previous.id, to: scene.id, decisions } };
          previous = undefined;
          try {
            if (handoff.duration > 0) yield* sample(handoff.duration, 0, fps, handoff.sample);
          } finally {
            handoff.finish();
          }
        }
        const active = activeRanges(tl);
        let hasCaptured = false;
        let lastPainted = 0;
        let from = 0;
        for (let i = 0; i < scene.steps; i++) {
          const to = tl.labels[`step${i}`];
          if (!Number.isFinite(to) || to < from)
            throw new Error(`Missing or out-of-order label step${i}`);
          const at = { scene: scene.id, beat: scene.beatNames?.[i] ?? `step${i}` };
          yield { begin: at };
          const seconds = to - from;
          const beatHold = scene.holds?.[i] ?? hold;
          const count = Math.round(seconds * fps);
          if (!Number.isSafeInteger(count) || count < 0) throw new Error('Invalid video interval');
          let idle = 0;
          // Count back from the label so the router's subframe gaps do not stretch a move.
          for (let remaining = count - 1; remaining > 0; remaining--) {
            const t = from + (1 - remaining / (seconds * fps)) * seconds;
            if (!hasCaptured || hasActivity(active, lastPainted, t)) {
              if (idle) {
                yield { repeat: idle };
                idle = 0;
              }
              tl.time(t, false);
              lastPainted = t;
              hasCaptured = true;
              if (pending !== undefined) {
                yield { subtitles: pending };
                pending = undefined;
              }
              yield 1;
            } else {
              idle++;
            }
          }
          if (idle) {
            yield { repeat: idle };
            idle = 0;
          }
          const endDirty = !hasCaptured || count === 0 || hasActivity(active, lastPainted, to);
          if (endDirty) {
            tl.time(to, false);
            lastPainted = to;
          }
          const emitPending = function* () {
            if (pending !== undefined) {
              yield { subtitles: pending };
              pending = undefined;
            }
          };
          if (beatHold === undefined) {
            yield* emitPending();
            if (endDirty) hasCaptured = true;
            yield endDirty ? 'auto' : { repeat: 'auto' };
          } else {
            const still = Math.round(beatHold * fps);
            if (!Number.isSafeInteger(still) || still < 0) throw new Error('Invalid video hold');
            const copies = (count ? 1 : 0) + still;
            if (copies) {
              yield* emitPending();
              if (endDirty) hasCaptured = true;
              yield endDirty ? copies : { repeat: copies };
            }
          }
          yield { stop: { ...at, motionSec: seconds } };
          from = to;
        }
        if (transitions && index < selected.length - 1)
          previous = { id: scene.id, board: captureScene(stage.svg, stage.dom) };
      } finally {
        tl.kill();
        try {
          scene.teardown?.();
        } finally {
          stage.destroy();
        }
      }
    }
  }

  async function digest(timing: RenderTiming): Promise<string | null> {
    if (typeof crypto === 'undefined' || !crypto.subtle) return null;
    if (timing.scene) {
      const idx = scenes.findIndex((s) => s.id === timing.scene);
      const current = idx >= 0 ? scenes[idx] : undefined;
      if (current?.video) return null;
      if (timing.leadIn && timing.transitions && current && transitionKind(current) !== 'cut') {
        const prior =
          timing.priorScene !== undefined
            ? scenes.find((s) => s.id === timing.priorScene)
            : idx > 0
              ? scenes[idx - 1]
              : undefined;
        if (prior?.video) return null;
      }
    }
    const chunks: string[] = [
      `${dimensions.width}x${dimensions.height}`,
      document.documentElement.dataset.theme ?? '',
      host.dataset.theme ?? '',
      collectStyles(),
    ];
    let size = chunks.reduce((sum, s) => sum + s.length, 0);
    let rolling = '';
    const flush = async () => {
      if (!chunks.length) return;
      rolling = await sha256Hex(rolling ? [rolling, ...chunks] : chunks);
      chunks.length = 0;
      size = 0;
    };
    const push = async (value: string) => {
      chunks.push(value);
      size += value.length;
      if (size >= 2_000_000) await flush();
    };
    const assets = new Set<string>();
    for await (const event of runFrames(timing, assets)) {
      await push(JSON.stringify(event));
      const isCapture = typeof event === 'number' || event === 'auto';
      if (isCapture) {
        await push(root.innerHTML);
        recordImageAssets(root, assets);
        const portal = document.querySelector('.scene-transition');
        if (portal) {
          await push(portal.innerHTML);
          recordImageAssets(portal, assets);
        }
        const canvas = snapshotCanvasState(root);
        if (canvas) await push(canvas);
        const video = root.querySelector('video');
        if (video) {
          await push(
            `video:${video.currentSrc}:${video.duration}:${video.videoWidth}x${video.videoHeight}`,
          );
        }
      }
    }
    for (const assetUrl of [...assets].sort()) {
      try {
        const res = await fetch(assetUrl, { cache: 'no-store' });
        if (!res.ok || res.type === 'opaque') return null;
        const hash = toHex(await crypto.subtle.digest('SHA-256', await res.arrayBuffer()));
        await push(`asset:${assetUrl}=${hash}`);
      } catch {
        return null;
      }
    }
    await flush();
    return rolling;
  }

  (window as RenderWindow).__explanimRender = {
    size: dimensions,
    scenes: scenes.map((scene) => scene.id),
    catalog,
    frames: (timing) => runFrames(timing),
    digest,
  };
}
