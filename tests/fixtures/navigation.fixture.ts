import { Deck } from '../../src/core/deck.js';
import type { Scene } from '../../src/core/types.js';
import '../../src/presentation/stage.css';

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
function markerOpacity() {
  return Math.max(
    0,
    ...[...document.querySelectorAll<HTMLElement>('[data-nav-marker]')].map((el) => {
      if (document.fullscreenElement && !document.fullscreenElement.contains(el)) return 0;
      let opacity = 1;
      for (let node: Element | null = el; node; node = node.parentElement) {
        const css = getComputedStyle(node);
        if (css.visibility !== 'visible' || css.display === 'none') return 0;
        opacity *= Number(css.opacity);
      }
      return opacity;
    }),
  );
}
async function run(reduced: boolean, fullscreen = false, toggleDuringBuild = false) {
  document.body.style.cssText = 'margin:0;background:black';
  const host = document.createElement('div');
  host.style.cssText = 'position:relative;width:800px;height:450px';
  document.body.append(host);
  if (fullscreen) await host.requestFullscreen();
  let gate: Promise<void> | undefined,
    release = () => {};
  const wait = () => {
    gate = new Promise<void>((resolve) => {
      release = resolve;
    });
  };
  const scenes: Scene[] = Array.from({ length: 3 }, (_, i) => ({
    id: `scene-${i}`,
    title: `Scene ${i}`,
    steps: 2,
    async build(ctx) {
      if (gate) await gate;
      const label = document.createElement('div');
      label.dataset.navMarker = String(i);
      label.textContent = `Scene ${i}`;
      label.style.cssText = 'position:absolute;left:50px;top:50px;color:white;font:50px sans-serif';
      ctx.stage.dom.append(label);
      ctx.tl.addLabel('step0', 0);
      ctx.tl.to({}, { duration: 0.02 });
      ctx.tl.call(
        () => {
          if (Number(getComputedStyle(ctx.stage.dom).opacity) < 0.99)
            throw new Error('Seek callback measured a hidden stage');
        },
        [],
        0.01,
      );
      ctx.tl.addLabel('step1');
    },
  }));
  const deck = new Deck(host, scenes, {
    reduced,
    navigation: false,
    buttons: false,
    syncHash: false,
    globalProgress: false,
    profile: true,
  });
  await deck.start();
  const sample = async (action: () => Promise<void>) => {
    wait();
    const started = performance.now();
    const work = action();
    if (toggleDuringBuild && !document.fullscreenElement) {
      await host.requestFullscreen();
    }
    let uncovered = 0;
    for (let i = 0; i < 7; i++) {
      await frame();
      if (markerOpacity() < 0.95) uncovered++;
    }
    gate = undefined;
    release();
    await work;
    return { uncovered, elapsed: Math.round(performance.now() - started) };
  };
  const forward = await sample(() => deck.goTo(1, 0));
  await deck.goTo(1, 1);
  const backward = await sample(() => deck.goTo(1, 0));
  const seek = await sample(() => deck.seekTime(0.02));
  const jump = await sample(() => deck.goTo(0, 0));
  wait();
  const queued = deck.goTo(1, 0);
  deck.nextScene();
  await frame();
  await frame();
  const rapidUncovered = markerOpacity() < 0.95;
  gate = undefined;
  release();
  await queued;
  await deck.whenSettled();
  const result = {
    reduced,
    fullscreen,
    toggleDuringBuild,
    forward,
    backward,
    seek,
    jump,
    rapidUncovered,
    position: deck.position,
  };
  deck.destroy();
  if (document.fullscreenElement === host) await document.exitFullscreen();
  host.remove();
  return result;
}
async function instantCallbacks() {
  const host = document.createElement('div');
  host.style.cssText = 'position:relative;width:800px;height:450px';
  document.body.append(host);
  let value = 0;
  const scene: Scene = {
    id: 'stateful',
    title: 'Stateful calculation',
    steps: 3,
    build(ctx) {
      value = 1;
      ctx.tl.addLabel('step0', 0);
      ctx.tl.call(
        () => {
          value *= 10;
        },
        [],
        0.01,
      );
      ctx.tl.addLabel('step1', 0.02);
      ctx.tl.call(
        () => {
          value += 1;
        },
        [],
        0.03,
      );
      ctx.tl.addLabel('step2', 0.04);
      ctx.tl.to({}, { duration: 0.01 }, 0.04);
    },
  };
  const deck = new Deck(host, [scene], {
    reduced: true,
    navigation: false,
    buttons: false,
    syncHash: false,
    globalProgress: false,
  });
  await deck.start();
  const values = [value];
  await deck.goTo(0, 1);
  values.push(value);
  await deck.goTo(0, 2);
  values.push(value);
  await deck.goTo(0, 1);
  values.push(value);
  await deck.goTo(0, 2);
  values.push(value);
  await deck.seekTime(0.04);
  values.push(value);
  deck.destroy();
  host.remove();
  return values;
}
Object.assign(window, { navigationFixture: { run, instantCallbacks } });
