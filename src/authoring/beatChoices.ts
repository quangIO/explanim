import { createOverlay } from './overlay.js';

/** Explicit scene controls, with no router, clock, or global event listener. */
export function createBeatChoices(options: {
  mount: HTMLElement;
  x: number;
  y: number;
  width: number;
  label: string;
  className?: string;
  choices: readonly { id: string; label: string }[];
  onSelect: (id: string) => void;
}) {
  const ids = options.choices.map((choice) => choice.id);
  if (!ids.length || ids.some((id) => !id) || new Set(ids).size !== ids.length)
    throw new Error('Beat choices need unique, nonempty identities');
  const element = createOverlay({ ...options, className: options.className });
  element.setAttribute('role', 'group');
  element.setAttribute('aria-label', options.label);
  const events = new AbortController();
  const buttons = options.choices.map((choice) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = choice.label;
    button.dataset.beatChoice = choice.id;
    button.addEventListener('click', () => options.onSelect(choice.id), { signal: events.signal });
    element.append(button);
    return button;
  });
  const select = (id: string) => {
    if (!ids.includes(id)) throw new Error(`Unknown beat choice: ${id}`);
    buttons.forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.beatChoice === id));
    });
  };
  select(ids[0]);
  return {
    element,
    buttons,
    select,
    destroy() {
      events.abort();
      element.remove();
    },
  };
}
