import { svgEl } from '../core/dom.js';
import { resolveStageSize, type StageSize } from '../core/size.js';
import { createShortcutGuide } from './shortcuts.js';
import {
  annotationColors,
  applyAnnotation,
  initialAnnotations,
  isAnnotationAction,
  isAnnotationState,
  type AnnotationAction,
  type AnnotationColor,
  type AnnotationPoint,
  type AnnotationStroke,
} from './annotationState.js';

const rounded = (value: number) => Math.round(value * 10) / 10;
const xy = (point: AnnotationPoint) => `${rounded(point.x)} ${rounded(point.y)}`;
function strokePath({ points }: AnnotationStroke): string {
  if (points.length === 1) return `M${xy(points[0])}l0.01 0`;
  let path = `M${xy(points[0])}`;
  for (let i = 1; i < points.length - 1; i++) {
    const point = points[i],
      next = points[i + 1];
    path += `Q${xy(point)} ${rounded((point.x + next.x) / 2)} ${rounded((point.y + next.y) / 2)}`;
  }
  return path + `L${xy(points.at(-1)!)}`;
}

/** A retained, vector teaching layer. It has no animation loop and stays out
 * of scene snapshots and PDF export. The caller owns commands and transport. */
export function createAnnotationSurface(
  mount: HTMLElement,
  options: {
    onInput(action: AnnotationAction): void;
    toolbarMount?: HTMLElement;
    size?: Partial<StageSize>;
  },
) {
  const size = resolveStageSize(options.size);
  const { width, height } = size;
  let state = initialAnnotations();
  let captured: number | null = null;
  const events = new AbortController(),
    signal = events.signal;
  const root = document.createElement('div');
  root.className = 'annotation-root';
  const svg = svgEl('svg', {
    class: 'annotation-surface',
    viewBox: `0 0 ${width} ${height}`,
    preserveAspectRatio: 'xMidYMid meet',
    'aria-hidden': 'true',
  });
  const ink = svgEl('g', { class: 'annotation-ink', 'pointer-events': 'none' });
  const cursor = svgEl('g', {
    class: 'annotation-cursor',
    visibility: 'hidden',
    'pointer-events': 'none',
  });
  cursor.append(
    svgEl('circle', { class: 'annotation-cursor-halo', r: 11 }),
    svgEl('circle', { class: 'annotation-cursor-core', r: 3.5 }),
  );
  svg.append(ink, cursor);
  root.append(svg);
  mount.append(root);
  const paths = new Map<
    number,
    {
      group: SVGGElement;
      outline: SVGPathElement;
      ink: SVGPathElement;
      points: AnnotationPoint[];
      length: number;
    }
  >();

  const toolbar = document.createElement('div');
  toolbar.className =
    'annotation-toolbar ' +
    (options.toolbarMount ? 'annotation-toolbar-static' : 'annotation-toolbar-floating');
  toolbar.setAttribute('role', 'toolbar');
  toolbar.setAttribute('aria-label', 'Teaching tools');
  toolbar.setAttribute('aria-orientation', options.toolbarMount ? 'horizontal' : 'vertical');
  const controls = document.createElement('div');
  controls.className = 'annotation-controls';
  toolbar.append(controls);
  const button = (name: string, key: string, action: AnnotationAction) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.dataset.annotationAction = action.type === 'tool' ? action.tool : action.type;
    el.title = `${name} (${key})`;
    el.setAttribute('aria-label', el.title);
    el.setAttribute('aria-keyshortcuts', key);
    const shortcut = document.createElement('kbd');
    shortcut.textContent = key;
    const caption = document.createElement('span');
    caption.textContent = name;
    el.append(shortcut, caption);
    el.addEventListener('click', () => options.onInput(action), { signal });
    controls.append(el);
    return el;
  };
  const pointerButton = button('Pointer', 'P', { type: 'tool', tool: 'laser' });
  const penButton = button('Pen', 'B', { type: 'tool', tool: 'pen' });
  const palette = document.createElement('div');
  palette.className = 'annotation-colors';
  palette.setAttribute('role', 'group');
  palette.setAttribute('aria-label', 'Ink color');
  controls.append(palette);
  const colorButtons = (Object.entries(annotationColors) as Array<[AnnotationColor, string]>).map(
    ([color, value], i) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'annotation-swatch';
      el.style.setProperty('--swatch', value);
      el.title = `${color} ink (${i + 1})`;
      el.setAttribute('aria-label', el.title);
      el.setAttribute('aria-keyshortcuts', String(i + 1));
      el.addEventListener('click', () => options.onInput({ type: 'color', color }), { signal });
      palette.append(el);
      return { color, el };
    },
  );
  const undoButton = button('Undo', 'Z', { type: 'undo' });
  const clearButton = button('Clear', 'C', { type: 'clear' });
  const helpButton = button('Help', '?', { type: 'help' });
  button('Done', 'Esc', { type: 'off' });
  const help = document.createElement('div');
  help.className = 'annotation-help';
  toolbar.append(help);
  // A sibling can sit above the host's navigation buttons without raising the
  // full drawing surface over them.
  (options.toolbarMount ?? mount).append(toolbar);

  const render = () => {
    root.dataset.mode = state.mode;
    root.dataset.strokeCount = String(state.strokes.length);
    root.style.setProperty('--annotation-color', annotationColors[state.color]);
    const live = new Set(state.strokes.map((stroke) => stroke.id));
    for (const [id, path] of paths)
      if (!live.has(id)) {
        path.group.remove();
        paths.delete(id);
      }
    for (const stroke of state.strokes) {
      let path = paths.get(stroke.id);
      if (!path) {
        const group = svgEl('g', { 'data-ink-stroke': stroke.id });
        const outline = svgEl('path', { class: 'annotation-stroke-outline' });
        const paint = svgEl('path', {
          class: 'annotation-stroke',
          stroke: annotationColors[stroke.color],
        });
        group.append(outline, paint);
        ink.append(group);
        path = { group, outline, ink: paint, points: [], length: 0 };
        paths.set(stroke.id, path);
      }
      if (stroke.points !== path.points || stroke.points.length !== path.length) {
        const d = strokePath(stroke);
        path.outline.setAttribute('d', d);
        path.ink.setAttribute('d', d);
        path.ink.setAttribute('stroke', annotationColors[stroke.color]);
        path.points = stroke.points;
        path.length = stroke.points.length;
      }
    }
    cursor.setAttribute('visibility', state.pointer && state.mode !== 'off' ? 'visible' : 'hidden');
    if (state.pointer) cursor.setAttribute('transform', `translate(${xy(state.pointer)})`);
    toolbar.hidden = !options.toolbarMount && state.mode === 'off' && !state.help;
    if (state.help && !help.childElementCount)
      help.append(createShortcutGuide(!options.toolbarMount));
    help.hidden = !state.help;
    helpButton.setAttribute('aria-pressed', String(state.help));
    pointerButton.setAttribute('aria-pressed', String(state.mode === 'laser'));
    penButton.setAttribute('aria-pressed', String(state.mode === 'pen'));
    colorButtons.forEach(({ color, el }) =>
      el.setAttribute('aria-pressed', String(state.color === color)),
    );
    undoButton.disabled = clearButton.disabled = state.strokes.length === 0;
  };
  const pointAt = (event: PointerEvent, clamp = false): AnnotationPoint | null => {
    const matrix = svg.getScreenCTM();
    if (!matrix) return null;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    if (!clamp && (point.x < 0 || point.x > width || point.y < 0 || point.y > height)) return null;
    return {
      x: rounded(Math.max(0, Math.min(width, point.x))),
      y: rounded(Math.max(0, Math.min(height, point.y))),
    };
  };
  const sendPointer = (phase: 'down' | 'move' | 'up' | 'leave', points: AnnotationPoint[]) => {
    if (state.scene >= 0) options.onInput({ type: 'pointer', scene: state.scene, phase, points });
  };
  const leave = () => sendPointer('leave', []);
  const releaseCapture = () => {
    const id = captured;
    captured = null;
    if (id !== null && svg.hasPointerCapture(id)) svg.releasePointerCapture(id);
  };
  svg.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button !== 0 || state.mode === 'off') return;
      const point = pointAt(event);
      if (!point) return;
      event.preventDefault();
      if (state.mode === 'pen') {
        captured = event.pointerId;
        svg.setPointerCapture(event.pointerId);
      }
      sendPointer('down', [point]);
    },
    { signal },
  );
  svg.addEventListener(
    'pointermove',
    (event) => {
      if (state.mode === 'off' || (captured !== null && event.pointerId !== captured)) return;
      const events = captured === null ? [event] : event.getCoalescedEvents?.() || [event];
      const points = (events.length ? events : [event])
        .slice(-64)
        .map((item) => pointAt(item, captured !== null))
        .filter((point): point is AnnotationPoint => point !== null);
      if (points.length) sendPointer('move', points);
      else leave();
    },
    { signal },
  );
  const release = (event: PointerEvent) => {
    if (captured !== null && event.pointerId !== captured) return;
    const point = pointAt(event, captured !== null);
    if (point) sendPointer('up', [point]);
    releaseCapture();
  };
  svg.addEventListener('pointerup', release, { signal });
  svg.addEventListener(
    'pointercancel',
    (event) => {
      release(event);
      leave();
    },
    { signal },
  );
  svg.addEventListener(
    'pointerleave',
    () => {
      if (captured === null) leave();
    },
    { signal },
  );
  addEventListener(
    'blur',
    () => {
      if (state.active !== null && state.pointer) sendPointer('up', [state.pointer]);
      releaseCapture();
      leave();
    },
    { signal },
  );
  render();
  return {
    get state() {
      return state;
    },
    snapshot: () => structuredClone(state),
    apply(action: unknown) {
      if (!isAnnotationAction(action, size) || !applyAnnotation(state, action)) return false;
      if (state.mode !== 'pen' || state.active === null) releaseCapture();
      render();
      return true;
    },
    replace(snapshot: unknown) {
      if (!isAnnotationState(snapshot, size)) return false;
      state = structuredClone(snapshot);
      if (state.mode !== 'pen' || state.active === null) releaseCapture();
      render();
      return true;
    },
    destroy() {
      events.abort();
      root.remove();
      toolbar.remove();
      paths.clear();
    },
  };
}
