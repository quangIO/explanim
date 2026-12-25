import {
  Diagram,
  GraphWalk,
  FlowPipeline,
  Bisect,
  BitField,
  ByteGrid,
} from '../../src/svg/index.js';
import { Stage } from '../../src/core/index.js';
import {
  Deck,
  createSlide,
  createCellStrip,
  createModelMotion,
  carry,
  fitStage,
  capturePrintPage,
  createAnnotationSurface,
  resolveStageSize,
  type Scene,
  type StageSize,
} from '../../src/index.js';

function host(width: number, height: number) {
  const element = document.createElement('div');
  Object.assign(element.style, {
    position: 'relative',
    width: `${width}px`,
    height: `${height}px`,
    background: '#fff',
  });
  document.body.append(element);
  return element;
}
function scenes(): Scene[] {
  return [0, 1].map((index) =>
    createSlide({
      id: `test-${index}`,
      title: `Test ${index}`,
      setup(ctx) {
        const cell = createCellStrip({
          mount: ctx.stage.svg,
          x: 0,
          y: 80,
          items: [{ key: 'reading', value: '22', label: 'Observed' }],
          cell: { width: 160, height: 90, gap: 0, valueY: 58, labelY: 120 },
          style: {
            outline: { fill: '#fff', stroke: '#345', 'stroke-width': 2 },
            value: { fill: '#174', 'font-size': 36 },
            label: { fill: '#345', 'font-size': 20 },
          },
        });
        carry(cell.element, 'observation');
        const motion = createModelMotion({
          timeline: ctx.tl,
          reduced: ctx.reduced,
          initial: { x: index ? 300 : 80 },
          render: ({ x }) => cell.element.setAttribute('transform', `translate(${x} 80)`),
        });
        return { cell, motion };
      },
      beats: [
        {
          animate(_ctx, { motion }) {
            motion.to({ x: 300 }, { duration: 0.16 });
          },
        },
      ],
      dispose({ cell, motion }) {
        motion.destroy();
        cell.destroy();
      },
    }),
  );
}

async function entryContract() {
  const mount = host(600, 400);
  const make = (id: string, entry = false) =>
    createSlide({
      id,
      title: id,
      setup(ctx) {
        const cells = createCellStrip({
          mount: ctx.stage.svg,
          x: 0,
          y: 80,
          items: [{ key: 'value', value: '22' }],
          cell: { width: 120, height: 80, gap: 0, valueY: 50 },
          style: { outline: { fill: '#fff', stroke: '#345' }, value: { fill: '#174' } },
        });
        carry(cells.element, 'entry-value', { retain: true });
        const motion = createModelMotion({
          timeline: ctx.tl,
          reduced: ctx.reduced,
          initial: { x: 80 },
          render: ({ x }) => {
            cells.element.setAttribute('transform', `translate(${x} 0)`);
            cells.element.dataset.entryX = String(x);
          },
        });
        return { cells, motion };
      },
      ...(entry
        ? {
            entry: {
              from: 'entry-source',
              animate: (
                _ctx: unknown,
                { motion }: { motion: ReturnType<typeof createModelMotion<{ x: number }>> },
              ) => {
                motion.to({ x: 160 }, { duration: 0.3 });
              },
            },
          }
        : {}),
      beats: [
        {
          animate: (_ctx, { motion }) => {
            motion.to({ x: 240 }, { duration: 0.15 });
          },
        },
      ],
      dispose({ cells, motion }) {
        motion.destroy();
        cells.destroy();
      },
    });
  const deck = new Deck(
    mount,
    [make('entry-source'), make('entry-destination', true), make('elsewhere')],
    {
      navigation: false,
      buttons: false,
      syncHash: false,
      globalProgress: false,
      reduced: false,
    },
  );
  const x = () => Number(mount.querySelector<SVGElement>('[data-entry-x]')?.dataset.entryX);
  const portal = async () => {
    while (!document.querySelector('.scene-transition'))
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  };
  await deck.start();
  const first = deck.goTo(1);
  await portal();
  const incoming = x();
  let intermediate = false;
  while (!deck.settled) {
    const value = x();
    if (value > 80 && value < 160) intermediate = true;
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
  await first;
  const completed = x();
  await deck.goTo(0);
  const resizing = deck.goTo(1);
  await portal();
  dispatchEvent(new Event('resize'));
  await resizing;
  const resized = x();
  await deck.goTo(0);
  const arriving = deck.goTo(1);
  await portal();
  await deck.goTo(1, 1);
  await arriving;
  const interrupted = x();
  await deck.goTo(2);
  await deck.goTo(1);
  const reverse = x();
  deck.destroy();
  mount.remove();
  return { incoming, intermediate, completed, resized, interrupted, reverse };
}

function widgets() {
  const mount = host(600, 400);
  const stage = new Stage(mount);
  const ctx = stage.ctx();
  const config = {
    x: 0,
    y: 0,
    nodes: [
      { id: 'a', x: 0, y: 0, w: 80, h: 30 },
      { id: 'b', x: 220, y: 0, w: 80, h: 30 },
    ],
    edges: [{ from: 'a', to: 'b', label: 'link' }],
  };
  for (let i = 0; i < 2; i++) {
    const diagram = new Diagram().mount(ctx, config);
    const path = ctx.svg.querySelectorAll('.dg-edge')[i];
    const label = ctx.svg.querySelectorAll('.dg-edge-label')[i];
    diagram.set({ active: 0 });
    if (!path.isConnected || !label.isConnected)
      throw new Error('Diagram replaced a retained edge');
    new GraphWalk()
      .mount(ctx, {
        x: 0,
        y: 0,
        nodes: config.nodes.map((n) => ({ ...n, nx: n.x, ny: n.y, label: n.id })),
        edges: [{ from: 'a', to: 'b', field: 'link' }],
      })
      .set({ active: 0 });
    new FlowPipeline()
      .mount(ctx, { x: 0, y: 0, rows: [{ id: 'row', dir: 'lr', label: 'send' }] })
      .set({ step: 0 });
    new Bisect().mount(ctx, { x: 0, y: 0, w: 300, value: 1.5 });
  }
  const ids = [...ctx.svg.querySelectorAll('[id]')].map((n) => n.id);
  const references = [...ctx.svg.querySelectorAll('[marker-end],[clip-path]')];
  const local = references.every((node) => {
    const url = node.getAttribute('marker-end') ?? node.getAttribute('clip-path')!;
    const id = url.slice(5, -1);
    return node.closest('svg > g')?.contains(document.getElementById(id));
  });
  const bits = new BitField();
  const bytes = new ByteGrid();
  for (let i = 0; i < 2; i++) {
    bits.mount(ctx, { x: 0, y: 0, value: 5, bits: 4 });
    bytes.mount(ctx, { x: 0, y: 0, bytes: [1, 2, 3, 4] });
    bytes.set({ overlay: 'float', win: 0 });
  }
  const result = {
    unique: ids.length === new Set(ids).size,
    local,
    references: references.length,
    bits: ctx.svg.querySelectorAll('.bf-bit').length,
    bytes: ctx.svg.querySelectorAll('.bg-cell').length,
  };
  stage.destroy();
  mount.remove();
  return result;
}

async function run() {
  const size: StageSize = { width: 600, height: 800 };
  const mount = host(300, 400),
    otherMount = host(480, 270);
  mount.style.setProperty('--fit', '0.25');
  mount.style.setProperty('--stage-width', '330px');
  const firstScenes = scenes();
  const options = { navigation: false, buttons: false, syncHash: false, globalProgress: false };
  const first = new Deck(mount, firstScenes, { ...options, size, reduced: false });
  const other = new Deck(otherMount, scenes(), {
    ...options,
    size: { width: 960, height: 540 },
    reduced: true,
  });
  const stopFit = fitStage(mount, first.size),
    stopOtherFit = fitStage(otherMount, other.size);
  let firstEvents = 0,
    otherEvents = 0,
    globalEvents = 0;
  first.onProgress(() => firstEvents++);
  other.onProgress(() => otherEvents++);
  const globalProgress = () => globalEvents++;
  addEventListener('deck:progress', globalProgress);
  history.replaceState(null, '', '#s1.1');
  await first.start();
  await other.start();
  const starts = [first.position, other.position];
  await first.goTo(0, 1);
  await first.goTo(1, 0);
  await first.goTo(0, 1);
  // Interrupt a running beat with a backward rebuild and a scene change.
  const moving = first.goTo(0, 0);
  await moving;
  const forward = first.goTo(0, 1);
  await new Promise((resolve) => setTimeout(resolve, 20));
  const interrupted = first.goTo(1, 0);
  await Promise.all([forward, interrupted]);
  const page = capturePrintPage(first, firstScenes[1], 0);
  document.body.append(page);
  const printBounds = page.getBoundingClientRect();
  let annotations!: ReturnType<typeof createAnnotationSurface>;
  annotations = createAnnotationSurface(mount, {
    size: first.size,
    onInput: (action) => annotations.apply(action),
  });
  annotations.apply({ type: 'scene', scene: 1 });
  annotations.apply({ type: 'tool', tool: 'pen' });
  const inBounds = annotations.apply({
    type: 'pointer',
    scene: 1,
    phase: 'down',
    points: [{ x: 599, y: 799 }],
  });
  const outOfBounds = annotations.apply({
    type: 'pointer',
    scene: 1,
    phase: 'move',
    points: [{ x: 601, y: 100 }],
  });
  const result = {
    starts,
    firstEvents,
    otherEvents,
    globalEvents,
    position: first.position,
    otherPosition: other.position,
    size: first.size,
    viewBox: first.surfaces.svg.getAttribute('viewBox'),
    canvas: [first.surfaces.canvas.width, first.surfaces.canvas.height],
    layer: [
      first.surfaces.svg.getBoundingClientRect().width,
      first.surfaces.svg.getBoundingClientRect().height,
    ],
    print: [printBounds.width, printBounds.height],
    annotation: [
      inBounds,
      outOfBounds,
      mount.querySelector('.annotation-surface')?.getAttribute('viewBox'),
    ],
    finalTransform: first.surfaces.svg
      .querySelector('[data-continuity="observation"]')
      ?.getAttribute('transform'),
    leftovers: mount.querySelectorAll('.scene-transition').length,
  };
  annotations.destroy();
  page.remove();
  stopFit();
  stopOtherFit();
  first.destroy();
  other.destroy();
  if (
    mount.classList.contains('stage') ||
    mount.dataset.transitioning !== undefined ||
    mount.style.getPropertyValue('--fit') !== '0.25' ||
    mount.style.getPropertyValue('--stage-width') !== '330px'
  )
    throw new Error('Deck did not restore host styles');
  removeEventListener('deck:progress', globalProgress);
  const removed =
    mount.querySelectorAll('.layer').length + otherMount.querySelectorAll('.layer').length;
  mount.remove();
  otherMount.remove();

  // Destroy while setup is still awaiting external work.
  const delayedMount = host(300, 200);
  let resume!: () => void,
    signal!: AbortSignal,
    disposed = 0;
  const delayed = createSlide({
    id: 'delayed',
    title: 'Delayed',
    async setup(ctx) {
      signal = ctx.signal;
      await new Promise<void>((resolve) => {
        resume = resolve;
      });
      return {};
    },
    beats: [],
    dispose: () => disposed++,
  });
  const pendingDeck = new Deck(delayedMount, [delayed], { ...options, reduced: true });
  const pending = pendingDeck.start();
  pendingDeck.destroy();
  const aborted = signal.aborted;
  resume();
  await pending;
  const delayedLayers = delayedMount.querySelectorAll('.layer').length;
  delayedMount.remove();
  const retryMount = host(300, 200);
  const broken = createSlide({
    id: 'cleanup-failure',
    title: 'Cleanup failure',
    setup: () => ({}),
    beats: [],
    dispose() {
      throw new Error('cleanup failed');
    },
  });
  const retryDeck = new Deck(retryMount, [broken, scenes()[0]], { ...options, reduced: true });
  await retryDeck.start();
  let cleanupFailed = false;
  try {
    await retryDeck.goTo(1);
  } catch {
    cleanupFailed = true;
  }
  const settledAfterFailure = retryDeck.settled;
  await retryDeck.goTo(1);
  const retryPosition = retryDeck.position;
  retryDeck.destroy();
  retryMount.remove();
  let invalidSize = false;
  try {
    resolveStageSize({ width: NaN });
  } catch {
    invalidSize = true;
  }
  return {
    ...result,
    widgets: widgets(),
    entry: await entryContract(),
    removed,
    aborted,
    disposed,
    delayedLayers,
    invalidSize,
    cleanupFailed,
    settledAfterFailure,
    retryPosition,
  };
}

Object.assign(window, { frameworkFixture: { run } });
