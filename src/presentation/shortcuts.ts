/** Constructed only when help is first opened. No observers or animation clock. */
export function createShortcutGuide(audience: boolean): HTMLElement {
  const guide = document.createElement('div');
  guide.className = 'presentation-shortcuts';
  guide.setAttribute('role', 'region');
  guide.setAttribute('aria-label', 'Keyboard shortcuts');
  const section = (title: string, rows: readonly (readonly [string, string])[]) => {
    const group = document.createElement('section');
    const heading = document.createElement('h3');
    heading.textContent = title;
    const list = document.createElement('dl');
    for (const [keys, description] of rows) {
      const term = document.createElement('dt');
      const shortcut = document.createElement('kbd');
      shortcut.textContent = keys;
      term.append(shortcut);
      const definition = document.createElement('dd');
      definition.textContent = description;
      list.append(term, definition);
    }
    group.append(heading, list);
    guide.append(group);
  };
  section('Navigate', [
    ['←  →', 'Previous / next beat'],
    ['Space', 'Next beat'],
    ['↑  ↓', 'Previous / next slide'],
    ['Shift + ←  →', 'Previous / next slide'],
    ['H / L · K / J', 'Beat / slide navigation'],
    ...(audience ? ([['gg / G', 'First / last slide']] as const) : []),
  ]);
  if (audience)
    section('Present', [
      ['S', 'Open presenter view'],
      ['D / Shift+D', 'Play or pause video / restart'],
      ['R', 'Pair a phone remote'],
      ['Shift+R', 'End remote control'],
      ['E', 'Export PDF'],
      ['F', 'Toggle fullscreen'],
      ['.', 'Black screen / restore'],
    ]);
  else
    section('Present', [
      ['/', 'Find a slide'],
      ['.', 'Black screen / restore'],
      ['D / Shift+D', 'Play or pause video / restart'],
    ]);
  section('Teach', [
    ['P / B', 'Pointer / pen'],
    ['1  2  3', 'Gold / red / blue ink'],
    ['Z / C', 'Undo / clear ink'],
    ['Esc', 'Exit teaching tools'],
    ['?', 'Toggle this guide'],
  ]);
  if (import.meta.env.DEV && audience) {
    const link = document.createElement('a');
    link.className = 'presentation-inspector-link';
    link.textContent = 'Open authoring inspector';
    link.addEventListener('click', () => {
      const url = new URL(location.href);
      url.searchParams.set('debug', '1');
      link.href = url.href;
    });
    const url = new URL(location.href);
    url.searchParams.set('debug', '1');
    link.href = url.href;
    guide.append(link);
  }
  return guide;
}
