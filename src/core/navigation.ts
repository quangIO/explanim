export type NavigationAction = 'next' | 'prev' | 'nextScene' | 'prevScene';

/** Shared by the audience deck and presenter window. Callers keep focus and
 * browser-shortcut handling local, then dispatch the same navigation intent. */
export function navigationAction({
  key,
  shiftKey,
}: Pick<KeyboardEvent, 'key' | 'shiftKey'>): NavigationAction | undefined {
  if (key === 'ArrowRight') return shiftKey ? 'nextScene' : 'next';
  if (key === 'ArrowLeft') return shiftKey ? 'prevScene' : 'prev';
  if (key === ' ' || key === 'l') return 'next';
  if (key === 'h') return 'prev';
  if (key === 'ArrowDown' || key === 'j') return 'nextScene';
  if (key === 'ArrowUp' || key === 'k') return 'prevScene';
}
