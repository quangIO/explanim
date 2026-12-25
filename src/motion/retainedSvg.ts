import { svgEl } from '../core/dom.js';
import type { Rect } from '../core/geom.js';
import { bindTextToBox, normalizeTextBox } from '../core/textBox.js';
import type { TextBoxLayout, TextBoxPlacement } from '../core/textBox.js';

type Attributes = Record<string, string | number>;
export interface RetainedTextBox extends Omit<TextBoxPlacement, 'bounds'> {
  /** A sibling rect key, or explicit bounds in the shared group's coordinates. */
  box: string | Rect;
}
export interface RetainedSvgNode {
  tag: keyof SVGElementTagNameMap;
  attributes?: Attributes;
  text?: string;
  /** Opt in to bounds-owned, vertically centered text. */
  textBox?: RetainedTextBox;
}
export interface RetainedSvgOptions<Key extends string> {
  mount: SVGElement;
  attributes?: Attributes;
  /** Initial visibility is independent of every content update. */
  opacity?: number;
  nodes: Record<Key, RetainedSvgNode>;
}
export interface RetainedSvgPatch {
  attributes?: Attributes;
  text?: string;
  textBox?: RetainedTextBox;
}

const coordinates = ['x', 'y', 'dx', 'dy', 'rotate', 'textLength', 'transform'];
const geometry = ['x', 'y', 'width', 'height'];
const changesType = (name: string) =>
  name.startsWith('font-') ||
  [
    'class',
    'style',
    'letter-spacing',
    'word-spacing',
    'direction',
    'writing-mode',
    'text-rendering',
    'dominant-baseline',
  ].includes(name);
const checkCoordinates = (key: string, attributes?: Attributes) => {
  if (coordinates.some((key) => attributes?.[key] !== undefined))
    throw new Error(`Retained text ${key} coordinates belong to its textBox`);
};

/** Build once, patch in place. Updating content cannot reset wrapper opacity.
 * Owns one group and its keyed children; no private animation loop or timeline.
 */
export function createRetainedSvg<Key extends string>({
  mount,
  attributes,
  opacity = 1,
  nodes: specs,
}: RetainedSvgOptions<Key>) {
  const element = svgEl('g', attributes);
  const nodes = new Map<Key, SVGElement>();
  const textBoxes = new Map<Key, RetainedTextBox>();
  const layouts = new Map<Key, TextBoxLayout>();
  const dependents = new Map<string, Set<Key>>();
  let destroyed = false;
  const setOpacity = (value: number): void => {
    if (destroyed) throw new Error('Retained SVG has been destroyed');
    if (!Number.isFinite(value)) throw new RangeError('Retained SVG opacity must be finite');
    const next = String(Math.max(0, Math.min(1, value)));
    // Use the same property as reveal()/GSAP; a presentation attribute beneath
    // an old style-opacity tween would silently lose the visibility update.
    if (element.style.opacity !== next) element.style.opacity = next;
  };
  setOpacity(opacity);
  for (const [key, spec] of Object.entries(specs) as [Key, RetainedSvgNode][]) {
    if (!spec.textBox) continue;
    if (spec.tag !== 'text') throw new Error(`Retained textBox ${key} is not a text node`);
    checkCoordinates(key, spec.attributes);
    if (typeof spec.textBox.box === 'string') {
      if (specs[spec.textBox.box as Key]?.tag !== 'rect')
        throw new Error(`Retained textBox ${key} needs a sibling rect`);
    } else normalizeTextBox({ ...spec.textBox, bounds: spec.textBox.box });
  }
  for (const key of Object.keys(specs) as Key[]) {
    const spec = specs[key],
      node = svgEl(spec.tag, spec.attributes);
    if (spec.text !== undefined) node.textContent = spec.text;
    element.append(node);
    nodes.set(key, node);
  }
  mount.append(element);
  const node = (key: Key): SVGElement => {
    if (destroyed) throw new Error('Retained SVG has been destroyed');
    const result = nodes.get(key);
    if (!result) throw new Error(`Unknown retained SVG node: ${key}`);
    if (result.parentNode !== element)
      throw new Error(`Retained SVG node ${key} was detached; patch it instead of replacing it`);
    return result;
  };
  const placement = ({ box, ...options }: RetainedTextBox): TextBoxPlacement => {
    if (typeof box !== 'string') return normalizeTextBox({ ...options, bounds: box });
    const rect = node(box as Key);
    if (rect.localName !== 'rect') throw new Error(`Retained textBox needs a rect: ${box}`);
    const n = (key: string) => Number(rect.getAttribute(key) ?? 0);
    return normalizeTextBox({
      ...options,
      bounds: { x: n('x'), y: n('y'), w: n('width'), h: n('height') },
    });
  };
  const bind = (key: Key, next: RetainedTextBox, resolved = placement(next)) => {
    const target = node(key);
    if (target.localName !== 'text') throw new Error(`Retained textBox ${key} is not text`);
    const previous = textBoxes.get(key);
    if (typeof previous?.box === 'string') dependents.get(previous.box)?.delete(key);
    textBoxes.set(key, { ...next, box: typeof next.box === 'string' ? next.box : { ...next.box } });
    if (typeof next.box === 'string') {
      if (!dependents.has(next.box)) dependents.set(next.box, new Set());
      dependents.get(next.box)!.add(key);
      target.setAttribute('data-text-box-ref', next.box);
    } else target.removeAttribute('data-text-box-ref');
    const layout = layouts.get(key);
    if (layout) layout.place(resolved);
    else layouts.set(key, bindTextToBox(target as SVGTextElement, resolved));
  };
  try {
    for (const key of Object.keys(specs) as Key[])
      if (specs[key].textBox) bind(key, specs[key].textBox!);
  } catch (error) {
    for (const layout of layouts.values()) layout.destroy();
    element.remove();
    throw error;
  }
  return {
    element,
    node,
    setOpacity,
    update(key: Key, patch: RetainedSvgPatch): void {
      const target = node(key);
      const centered = patch.textBox
        ? { ...textBoxes.get(key), ...patch.textBox }
        : textBoxes.get(key);
      if (centered) checkCoordinates(key, patch.attributes);
      const resolved = patch.textBox ? placement(centered!) : undefined;
      let typographyChanged = false;
      for (const [name, value] of Object.entries(patch.attributes ?? {})) {
        if (target.getAttribute(name) !== String(value)) {
          target.setAttribute(name, String(value));
          typographyChanged ||= changesType(name);
        }
      }
      const textChanged = patch.text !== undefined && target.textContent !== patch.text;
      if (textChanged) target.textContent = patch.text!;
      if (patch.textBox) bind(key, centered!, resolved);
      if (textChanged || typographyChanged) layouts.get(key)?.refresh();
      if (geometry.some((name) => patch.attributes?.[name] !== undefined))
        for (const label of dependents.get(key) ?? [])
          layouts.get(label)!.place(placement(textBoxes.get(label)!));
    },
    /** Refresh after changing typography inherited from outside this group. */
    refreshText(): void {
      for (const [key, layout] of layouts) {
        layout.place(placement(textBoxes.get(key)!));
        layout.refresh();
      }
    },
    destroy(): void {
      for (const layout of layouts.values()) layout.destroy();
      element.remove();
      nodes.clear();
      textBoxes.clear();
      layouts.clear();
      dependents.clear();
      destroyed = true;
    },
  };
}
