import type { Deck } from '../core/deck.js';
import { SceneError, type TransitionReport } from '../core/diagnostics.js';
import type { ContinuityConnector } from '../core/continuity.js';
import css from './inspector.css?inline';

import { stageRegions } from '../authoring/region.js';
import { svgEl as svgNode } from '../core/dom.js';
import { inspectStage, type AuditIssue } from './audit.js';
const limit = 240;
const appendBounded = <T>(items: T[], value: T) => {
  items.push(value);
  if (items.length > limit) items.shift();
};
/** Explicit development session. Nothing here is imported by production. */
export function installDevtools(deck: Deck, mount: HTMLElement) {
  const host = document.createElement('div');
  host.dataset.explanimDevtools = '';
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = /* HTML */ `
    <style>
      ${css}
    </style>
    <svg class="overlay" aria-hidden="true"></svg>
    <aside aria-label="Deck inspector">
      <header>
        <strong>Explanim inspector</strong>
        <button data-action="close" title="Close inspector">×</button>
      </header>
      <label>
        Scene
        <select data-scene></select>
      </label>
      <label>
        Beat
        <select data-beat></select>
      </label>
      <div class="actions">
        <button data-action="previous">Previous</button>
        <button data-action="next">Next</button>
        <button data-action="replay">Replay</button>
        <button data-action="pause">Pause</button>
      </div>
      <div class="actions">
        <button data-action="back-frame">−1 frame</button>
        <button data-action="forward-frame">+1 frame</button>
        <select data-rate aria-label="Playback speed">
          <option value="0.1">0.1×</option>
          <option value="0.25">0.25×</option>
          <option value="0.5">0.5×</option>
          <option value="1" selected>1×</option>
          <option value="2">2×</option>
        </select>
      </div>
      <label>
        Timeline
        <input type="range" min="0" max="1" step="0.001" value="0" data-time />
      </label>
      <output data-clock></output>
      <details>
        <summary>Geometry overlays</summary>
        <label class="check">
          <input type="checkbox" data-boxes />
          Anchors and stage bounds
        </label>
        <label class="check">
          <input type="checkbox" data-clips />
          Clip bounds
        </label>
        <label class="check">
          <input type="checkbox" data-connectors />
          Connector endpoints
        </label>
        <label class="check">
          <input type="checkbox" data-regions />
          Layout regions
        </label>
        <label class="check">
          <input type="checkbox" data-issues />
          Lint this stop
        </label>
        <div data-issue-list></div>
        <p data-geometry></p>
      </details>
      <details>
        <summary>Last handoff</summary>
        <div data-handoff-report>No scene handoff yet.</div>
      </details>
      <details>
        <summary>Performance and diagnostics</summary>
        <svg data-graph viewBox="0 0 240 42" aria-label="Recent frame durations"><path /></svg>
        <output data-performance></output>
        <pre data-errors></pre>
        <button data-action="export">Export JSON</button>
        <button data-action="link">Copy reproduction link</button>
      </details>
      <p class="status" role="status"></p>
    </aside>
  `;
  mount.append(host);
  const $ = <T extends Element>(selector: string) => shadow.querySelector<T>(selector)!;
  const scene = $<HTMLSelectElement>('[data-scene]'),
    beat = $<HTMLSelectElement>('[data-beat]'),
    time = $<HTMLInputElement>('[data-time]'),
    overlay = $<SVGSVGElement>('.overlay');
  const catalog = deck.catalog;
  scene.replaceChildren(
    ...catalog.map((item, index) => new Option(`${index + 1}. ${item.title}`, item.id)),
  );
  let destroyed = false,
    scrubbing = false,
    raf = 0,
    lastFrame = 0,
    lastUI = 0,
    report: TransitionReport | undefined;
  const frames: number[] = [],
    measures: unknown[] = [],
    errors: unknown[] = [];
  const events = new AbortController();
  const status = (text: string) => {
    $<HTMLElement>('.status').textContent = text;
  };
  const captureError = (error: unknown) => {
    const at = deck.inspect();
    appendBounded(errors, {
      message: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
      scene: error instanceof SceneError ? error.sceneId : at.id,
      beat: error instanceof SceneError ? error.beat : at.beat,
      time: at.time,
      url:
        error instanceof SceneError && error.reproduction
          ? error.reproduction
          : at.scene >= 0
            ? deck.link()
            : location.href,
    });
    $<HTMLElement>('[data-errors]').textContent = JSON.stringify(errors.at(-1), null, 2);
    status(error instanceof Error ? error.message : String(error));
  };
  const run = (work: () => unknown) => {
    try {
      Promise.resolve(work()).catch(captureError);
    } catch (error) {
      captureError(error);
    }
  };
  const updateBeats = () => {
    const state = deck.inspect(),
      item = catalog[state.scene];
    if (!item) return;
    if (scene.value !== item.id || beat.dataset.sceneId !== item.id) {
      scene.value = item.id;
      beat.dataset.sceneId = item.id;
      beat.replaceChildren(
        ...item.beatNames.map((name, index) => new Option(`${index + 1}. ${name}`, name)),
      );
    }
    beat.selectedIndex = state.step;
  };
  const stopProgress = deck.onProgress(updateBeats);
  const enabled = (name: string) => $<HTMLInputElement>(`[data-${name}]`).checked;
  const drawGeometry = () => {
    const nodes: SVGElement[] = [];
    let outside = 0,
      clips = 0,
      connectors = 0;
    const root = deck.surfaces.dom.parentElement!,
      bounds = root.getBoundingClientRect();
    const rect = (
      box: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
      color: string,
      label = '',
    ) => {
      nodes.push(
        svgNode('rect', {
          x: box.left,
          y: box.top,
          width: box.width,
          height: box.height,
          fill: 'none',
          stroke: color,
          'stroke-width': 1,
        }) as SVGElement,
      );
      if (label) {
        const text = svgNode('text', {
          x: box.left + 3,
          y: Math.max(12, box.top - 3),
          fill: color,
          'font-size': 11,
        });
        text.textContent = label;
        nodes.push(text as SVGElement);
      }
    };
    if (enabled('boxes')) {
      rect(bounds, '#70f0bf', 'stage');
      for (const node of root.querySelectorAll<HTMLElement | SVGElement>('[data-continuity]')) {
        const box = node.getBoundingClientRect(),
          style = getComputedStyle(node);
        if (!box.width || !box.height || style.visibility === 'hidden' || +style.opacity === 0)
          continue;
        const overflow =
          box.left < bounds.left - 1 ||
          box.top < bounds.top - 1 ||
          box.right > bounds.right + 1 ||
          box.bottom > bounds.bottom + 1;
        if (overflow) outside++;
        rect(box, overflow ? '#ff7777' : '#70caff', node.dataset.continuity);
      }
    }
    if (enabled('clips'))
      for (const node of root.querySelectorAll<SVGGraphicsElement>('[clip-path]')) {
        const id = /url\(["']?#([^)'"\s]+)/.exec(node.getAttribute('clip-path') ?? '')?.[1];
        const clip = id
          ? deck.surfaces.svg.querySelector<SVGClipPathElement>(`#${CSS.escape(id)}`)
          : null;
        const matrix = node.getScreenCTM();
        if (!clip || !matrix) continue;
        for (const shape of clip.querySelectorAll<SVGGraphicsElement>(
          'rect,circle,ellipse,path,polygon',
        )) {
          const b = shape.getBBox(),
            m = matrix.multiply(shape.transform.baseVal.consolidate()?.matrix ?? new DOMMatrix());
          const points = [
            [b.x, b.y],
            [b.x + b.width, b.y],
            [b.x + b.width, b.y + b.height],
            [b.x, b.y + b.height],
          ].map(([x, y]) => new DOMPoint(x, y).matrixTransform(m));
          nodes.push(
            svgNode('polygon', {
              points: points.map((p) => `${p.x},${p.y}`).join(' '),
              fill: 'none',
              stroke: '#de99ff',
              'stroke-dasharray': '4 3',
            }) as SVGElement,
          );
          clips++;
        }
      }
    if (enabled('connectors'))
      for (const node of root.querySelectorAll<SVGGraphicsElement>('[data-continuity-connector]')) {
        const matrix = node.getScreenCTM();
        if (!matrix) continue;
        try {
          const spec = JSON.parse(node.dataset.continuityConnector!) as ContinuityConnector;
          for (const point of [spec.from, spec.to]) {
            const p = new DOMPoint(point.x, point.y).matrixTransform(matrix);
            nodes.push(
              svgNode('circle', {
                cx: p.x,
                cy: p.y,
                r: 5,
                fill: '#111',
                stroke: '#ffbd68',
                'stroke-width': 2,
              }) as SVGElement,
            );
          }
          connectors++;
        } catch {
          /* Invalid metadata is already rejected by carry(). */
        }
      }
    const layer = deck.surfaces.svg.getBoundingClientRect(),
      scale = layer.width / deck.size.width;
    const onStage = (box: { x: number; y: number; w: number; h: number }) => ({
      left: layer.left + box.x * scale,
      top: layer.top + box.y * scale,
      width: box.w * scale,
      height: box.h * scale,
    });
    if (enabled('regions'))
      for (const [name, box] of stageRegions(deck.surfaces.svg))
        rect(onStage(box), '#66e0ff', name);
    if (enabled('issues'))
      for (const { rule, severity, box } of issues)
        if (box) rect(onStage(box), severity === 'error' ? '#ff7777' : '#ffbd68', rule);
    overlay.replaceChildren(...nodes);
    $<HTMLElement>('[data-geometry]').textContent =
      `${outside} anchors outside stage; ${clips} clips; ${connectors} connectors.`;
  };
  let issues: AuditIssue[] = [];
  let linted = '';
  const lint = (at: string) => {
    if (!deck.settled || at === linted) return;
    linted = at;
    issues = inspectStage(deck.surfaces.svg, deck.surfaces.dom).issues;
    $<HTMLElement>('[data-issue-list]').replaceChildren(
      ...(issues.length ? issues : [{ rule: '', message: 'Nothing to fix here.' }]).map((found) => {
        const row = document.createElement('p');
        row.className = 'decision';
        row.append(Object.assign(document.createElement('strong'), { textContent: found.rule }));
        row.append(Object.assign(document.createElement('span'), { textContent: found.message }));
        return row;
      }),
    );
  };
  const drawUI = () => {
    const state = deck.inspect();
    if (enabled('issues')) lint(`${state.id} ${state.time}`);
    time.max = String(Math.max(0.001, state.duration));
    if (!scrubbing) time.value = String(state.time);
    $<HTMLOutputElement>('[data-clock]').textContent =
      `${state.time.toFixed(3)} / ${state.duration.toFixed(3)} s${state.building ? ' · rebuilding' : ''}`;
    $<HTMLButtonElement>('[data-action="pause"]').textContent = state.paused ? 'Resume' : 'Pause';
    const recent = frames.slice(-120),
      sorted = [...recent].sort((a, b) => a - b),
      p95 = sorted[Math.floor((sorted.length - 1) * 0.95)] ?? 0;
    $<SVGPathElement>('[data-graph] path').setAttribute(
      'd',
      recent
        .map((value, i) => `${i ? 'L' : 'M'}${i * 2},${42 - Math.min(40, value / 2)}`)
        .join(' '),
    );
    $<HTMLOutputElement>('[data-performance]').textContent =
      `Frame p95 ${p95.toFixed(1)} ms · ${recent.filter((v) => v > 50).length} frames over 50 ms`;
    if (['boxes', 'clips', 'connectors', 'regions', 'issues'].some(enabled)) drawGeometry();
    else if (overlay.childElementCount) overlay.replaceChildren();
  };
  const frame = (now: number) => {
    if (destroyed) return;
    if (lastFrame) appendBounded(frames, now - lastFrame);
    lastFrame = now;
    if (now - lastUI >= 150) {
      lastUI = now;
      drawUI();
    }
    raf = requestAnimationFrame(frame);
  };
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries())
      if (entry.entryType !== 'measure' || entry.name.startsWith('explanim:'))
        appendBounded(measures, entry.toJSON());
  });
  const entryTypes = ['measure', 'longtask', 'long-animation-frame'].filter((type) =>
    PerformanceObserver.supportedEntryTypes.includes(type),
  );
  observer.observe({ entryTypes });
  const snapshot = () => ({
    version: 1,
    url: deck.position.scene >= 0 ? deck.link() : location.href,
    userAgent: navigator.userAgent,
    viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
    state: deck.inspect(),
    catalog,
    transition: report,
    frames: [...frames],
    measures: [...measures],
    errors: [...errors],
  });
  const actions: Record<string, () => unknown> = {
    previous: () => deck.prev(),
    next: () => deck.next(),
    replay: () => deck.replay(),
    pause: () => (deck.inspect().paused ? deck.resume() : deck.pause()),
    'back-frame': () => {
      deck.pause();
      return deck.seekTime(deck.inspect().time - 1 / 60);
    },
    'forward-frame': () => {
      deck.pause();
      return deck.seekTime(deck.inspect().time + 1 / 60);
    },
    link: async () => {
      await navigator.clipboard.writeText(deck.link());
      status('Reproduction link copied.');
    },
    export: () => {
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(snapshot(), null, 2)], { type: 'application/json' }),
      );
      const a = document.createElement('a');
      a.href = url;
      a.download = `explanim-${deck.inspect().id ?? 'deck'}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
      status('Diagnostic report exported.');
    },
    close: () => destroy(),
  };
  shadow.addEventListener('keydown', (event) => event.stopPropagation());
  shadow.addEventListener('click', (event) => {
    const key = (event.target as Element).closest<HTMLButtonElement>('[data-action]')?.dataset
      .action;
    if (key) run(actions[key]);
  });
  scene.addEventListener('change', () =>
    run(() => {
      deck.resume();
      return deck.goTo(scene.value);
    }),
  );
  beat.addEventListener('change', () =>
    run(() => {
      deck.resume();
      return deck.goTo(scene.value, beat.value);
    }),
  );
  time.addEventListener('input', () => {
    scrubbing = true;
  });
  time.addEventListener('pointercancel', () => {
    scrubbing = false;
  });
  time.addEventListener('change', () =>
    run(() => {
      const target = +time.value;
      scrubbing = false;
      deck.pause();
      return deck.seekTime(target);
    }),
  );
  $<HTMLSelectElement>('[data-rate]').addEventListener('change', (event) =>
    deck.setPlaybackRate(+(event.target as HTMLSelectElement).value),
  );
  addEventListener('error', (event) => captureError(event.error ?? event.message), {
    signal: events.signal,
  });
  addEventListener('unhandledrejection', (event) => captureError(event.reason), {
    signal: events.signal,
  });
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    cancelAnimationFrame(raf);
    observer.disconnect();
    events.abort();
    stopProgress();
    host.remove();
    deck.setPlaybackRate(1);
    deck.resume();
  }
  updateBeats();
  raf = requestAnimationFrame(frame);
  return {
    destroy,
    transition(next: TransitionReport) {
      if (destroyed) return;
      report = next;
      const target = $<HTMLElement>('[data-handoff-report]');
      target.replaceChildren();
      const heading = document.createElement('p');
      heading.textContent = `${next.from} → ${next.to}`;
      target.append(heading);
      for (const item of next.decisions) {
        const row = document.createElement('p');
        row.className = 'decision';
        const key = document.createElement('strong');
        key.textContent = `${item.key}: ${item.mode}`;
        const reason = document.createElement('span');
        reason.textContent = item.reason;
        row.append(key, reason);
        target.append(row);
      }
    },
  };
}
