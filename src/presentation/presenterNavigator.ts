import type { Scene } from '../core/types.js';

/** Private, searchable navigation. Opening the picker never moves the audience. */
export function createPresenterNavigator(
  mount: HTMLElement,
  scenes: readonly Scene[],
  jump: (scene: number) => void,
) {
  const dialog = document.createElement('dialog');
  dialog.className = 'speaker-finder';
  dialog.innerHTML = /* HTML */ `
    <form method="dialog">
      <h2>Find a slide</h2>
      <button aria-label="Close slide finder">×</button>
    </form>
    <input type="search" placeholder="Slide number or title" aria-label="Find a slide" />
    <div class="speaker-finder-results"></div>
  `;
  mount.append(dialog);
  const input = dialog.querySelector<HTMLInputElement>('input')!;
  const results = dialog.querySelector<HTMLElement>('.speaker-finder-results')!;
  let current = -1;
  const render = () => {
    const q = input.value.trim().toLowerCase();
    results.replaceChildren();
    scenes.forEach((scene, i) => {
      if (q && String(i + 1) !== q && !`${scene.title} ${scene.id}`.toLowerCase().includes(q))
        return;
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.findScene = String(i);
      button.setAttribute('aria-current', String(i === current));
      const number = document.createElement('span');
      number.textContent = String(i + 1);
      const title = document.createElement('span');
      title.textContent = scene.title;
      button.append(number, title);
      button.onclick = () => {
        dialog.close();
        jump(i);
      };
      results.append(button);
    });
    if (!results.childElementCount) {
      const p = document.createElement('p');
      p.textContent = 'No matching slides';
      results.append(p);
    }
  };
  input.oninput = render;
  input.onkeydown = (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      results.querySelector<HTMLButtonElement>('button')?.click();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      results.querySelector<HTMLButtonElement>('button')?.focus();
    }
  };
  return {
    open(scene: number) {
      current = scene;
      input.value = '';
      render();
      if (!dialog.open) dialog.showModal();
      input.focus();
    },
    destroy() {
      dialog.remove();
    },
  };
}
