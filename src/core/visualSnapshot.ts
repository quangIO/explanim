let serial = 0;

/** Clone a rendered tree, including Canvas2D pixels which cloneNode omits. */
export function visualClone<T extends Element>(source: T): T {
  const clone = source.cloneNode(true) as T;
  // Most slide ink is SVG. Only canvases need anything beyond cloneNode;
  // walking every MathJax path for every copied label is needlessly expensive.
  const originals =
    source instanceof HTMLCanvasElement ? [source] : [...source.querySelectorAll('canvas')];
  const copies =
    clone instanceof HTMLCanvasElement ? [clone] : [...clone.querySelectorAll('canvas')];
  originals.forEach((node, i) => {
    const copy = copies[i];
    if (node instanceof HTMLCanvasElement && copy instanceof HTMLCanvasElement) {
      // All scene canvases are same-origin. A context-loss or tainted canvas
      // should only remove the visual copy, never block slide navigation.
      try {
        copy.getContext('2d')?.drawImage(node, 0, 0);
      } catch {
        /* keep a blank copy */
      }
    }
  });
  return clone;
}

/** Keep SVG markers, masks and clip paths local to each temporary copy. */
export function localizeIds(root: Element): void {
  const ids = new Map<string, string>();
  const prefix = `scene-copy-${++serial}-`;
  for (const node of [root, ...root.querySelectorAll('[id]')]) {
    if (node.id) {
      const previous = node.id;
      const replacement = prefix + previous;
      ids.set(previous, replacement);
      node.id = replacement;
    }
  }
  // A bundled MathJax equation usually has no IDs. Avoid scanning all glyph
  // attributes when there is nothing to remap.
  for (const node of ids.size ? [root, ...root.querySelectorAll('*')] : []) {
    for (const attr of [...node.attributes]) {
      let value = attr.value.replace(
        /url\(\s*(['"]?)#([^)'"\s]+)\1\s*\)/g,
        (match, quote: string, id: string) =>
          ids.has(id) ? `url(${quote}#${ids.get(id)}${quote})` : match,
      );
      if (attr.localName === 'href' && value.startsWith('#') && ids.has(value.slice(1))) {
        value = `#${ids.get(value.slice(1))}`;
      }
      if (value !== attr.value) node.setAttributeNS(attr.namespaceURI, attr.name, value);
    }
  }
  // Copies must never become focus targets or duplicate accessible content.
  for (const node of [root, ...root.querySelectorAll('[autofocus],[tabindex]')]) {
    node.removeAttribute('autofocus');
    if (node.hasAttribute('tabindex')) node.setAttribute('tabindex', '-1');
  }
}
