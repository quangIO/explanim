import { h, svgEl } from './dom.js';
import type { Deck } from './deck.js';

/** Keep controls outside the scaled scene so their touch targets stay usable. */
export function installControls(mount: HTMLElement, deck: Deck) {
  const nav = h('nav', { class: 'deck-controls', 'aria-label': 'Presentation' });
  const count = h('span', { class: 'deck-count', 'aria-live': 'polite', 'aria-atomic': 'true' });
  const stops = h('div', { class: 'deck-stops' });
  const button = (label: string, path: string, action: (event: MouseEvent) => void) => {
    const control = h('button', { type: 'button', 'aria-label': label, title: label });
    const icon = svgEl('svg', {
      viewBox: '0 0 24 24',
      width: 22,
      height: 22,
      'aria-hidden': 'true',
    });
    icon.append(
      svgEl('path', { d: path, stroke: 'currentColor', fill: 'none', 'stroke-width': 1.8 }),
    );
    control.append(icon);
    control.onclick = action;
    return control;
  };
  const previous = button('Previous beat', 'M20 12H4m7 -7 -7 7 7 7', (e) =>
    e.shiftKey ? deck.prevScene() : deck.prev(),
  );
  const next = button('Next beat', 'M4 12H20m-7 -7 7 7 -7 7', (e) =>
    e.shiftKey ? deck.nextScene() : deck.next(),
  );
  previous.className = 'nav-arrow nav-prev';
  next.className = 'nav-arrow nav-next';
  const replay = button('Replay beat', 'M4 4v6h6M4 10a8 8 0 1 1 1 7', () => void deck.replay());
  replay.className = 'nav-replay';
  nav.append(count, stops, replay, previous, next);
  mount.append(nav);

  let activeScene = -1;
  const unsubscribe = deck.onProgress(({ scene, scenes, step, steps, title }) => {
    previous.disabled = !scene && !step;
    next.disabled = scene === scenes - 1 && step === steps - 1;
    replay.disabled = step === 0 && !deck.inspect().labels.step0;
    count.textContent = scenes > 1 ? `${scene + 1} / ${scenes}` : `${step + 1} / ${steps}`;
    count.setAttribute('aria-label', `${title}, beat ${step + 1} of ${steps}`);
    if (scene !== activeScene) {
      activeScene = scene;
      stops.replaceChildren(
        ...Array.from({ length: steps }, (_, index) => {
          const stop = h('button', { type: 'button', 'aria-label': `Go to beat ${index + 1}` });
          stop.onclick = () => void deck.goTo(scene, index);
          return stop;
        }),
      );
    }
    Array.from(stops.children).forEach((el, index) => {
      el.setAttribute('aria-current', index === step ? 'step' : 'false');
      el.classList.toggle('visited', index < step);
    });
  });
  return () => {
    unsubscribe();
    nav.remove();
  };
}
