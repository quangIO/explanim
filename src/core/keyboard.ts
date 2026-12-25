import type { Deck } from './deck.js';
import { navigationAction } from './navigation.js';

/** Handle audience shortcuts without capturing editing or browser commands. */
export function installKeyboard(deck: Deck, signal: AbortSignal): void {
  let firstG = -Infinity;
  addEventListener(
    'keydown',
    (event) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.repeat)
        return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest('input,textarea,select,[contenteditable="true"],dialog[open]')) return;
      if (event.key === ' ' && target?.closest('button,a[href]')) return;

      const previous = firstG;
      firstG = -Infinity;
      if (event.key === 'g' && !event.shiftKey) {
        event.preventDefault();
        if (event.timeStamp - previous < 500) deck.first();
        else firstG = event.timeStamp;
        return;
      }
      const action = event.key === 'G' ? 'last' : navigationAction(event);
      if (action) {
        event.preventDefault();
        deck[action]();
      }
    },
    { signal },
  );
}
