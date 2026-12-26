import { createOverlay } from './overlay.js';
import { carry } from '../core/continuity.js';
import type { Rect } from '../core/geom.js';
import type { StageSize } from '../core/size.js';

export type SceneTextRole = 'chapter' | 'title' | 'caption';
/** Markup can carry a plain reading for subtitles and the presenter's notes. */
export type SceneText = string | { text: string } | { html: string; plain?: string };
export interface SceneFrameTheme {
  layout: {
    x: number;
    width: number;
    chapterY: number;
    titleY: number;
    /** Baseline of the first title line, to align SVG status items beside the heading. */
    titleBaseline?: number;
    captionY: number;
  };
  classes?: Partial<Record<SceneTextRole, string>>;
  styles?: Partial<Record<SceneTextRole, Partial<CSSStyleDeclaration>>>;
}

/** What the slide says without its markup. */
export function plainText(value: SceneText): string {
  if (typeof value === 'string') return value;
  if ('text' in value) return value.text;
  return (
    value.plain ??
    value.html
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/** Only `html` is markup. Everything else is shown literally. */
export function setSceneText(element: HTMLElement, value: SceneText): void {
  const markup = typeof value === 'object' && 'html' in value ? value : undefined;
  if (markup) element.innerHTML = markup.html;
  else element.textContent = plainText(value);
  if (markup?.plain === undefined) delete element.dataset.plainText;
  else element.dataset.plainText = markup.plain;
}

/** The part of the stage the frame leaves for the diagram: under a caption at the top, or
 * between the title and a caption at the bottom. */
export function safeArea({ width, height }: StageSize, theme?: SceneFrameTheme): Rect {
  if (!theme) return { x: 64, y: 48, w: width - 128, h: height - 96 };
  const { x, width: w, titleY, captionY } = theme.layout;
  const [top, bottom] =
    captionY > height / 2 ? [titleY + 60, captionY - 28] : [captionY + 56, height - 56];
  return { x, y: top, w, h: Math.max(0, bottom - top) };
}

/** Declare presentation semantics once, independently of the project's CSS.
 * Chapter identity survives a handoff; replacement prose never double-exposes. */
export function markSceneText<T extends HTMLElement>(element: T, role: SceneTextRole): T {
  if (role === 'chapter') {
    carry(element, `chapter-${(element.textContent ?? '').replace(/[^\p{L}\p{N}]+/gu, '-')}`);
  } else {
    element.dataset.handoffProse = role;
    if (role === 'title') {
      element.setAttribute('role', 'heading');
      element.setAttribute('aria-level', '1');
    }
    if (role === 'caption') element.setAttribute('aria-live', 'polite');
  }
  return element;
}

type FrameText = Partial<Record<SceneTextRole, SceneText>>;
/** The elements that were asked for, so a frame given a caption is known to have one. */
export type SceneFrame<Text extends FrameText> = {
  [Role in SceneTextRole]: Text[Role] extends SceneText ? HTMLDivElement : undefined;
} & { destroy(): void };

/** One brand/layout preset, many scenes. Literal strings are never HTML.
 * Owns only the text it is given; diagram layout and timeline stay with author. */
export function createSceneFrame<Text extends FrameText>({
  mount,
  theme,
  ...text
}: { mount: HTMLElement; theme: SceneFrameTheme } & Text): SceneFrame<Text> {
  const { x, width, chapterY, titleY, captionY } = theme.layout;
  if (![x, width, chapterY, titleY, captionY].every(Number.isFinite) || width <= 0)
    throw new Error('Scene frame needs finite positions and a positive width');
  const make = (role: SceneTextRole, y: number) => {
    const value = (text as FrameText)[role];
    if (value === undefined) return;
    const element = createOverlay({
      mount,
      x,
      y,
      width: role === 'chapter' ? undefined : width,
      className: theme.classes?.[role],
    });
    setSceneText(element, value);
    Object.assign(element.style, theme.styles?.[role]);
    return markSceneText(element, role);
  };
  const parts = {
    chapter: make('chapter', chapterY),
    title: make('title', titleY),
    caption: make('caption', captionY),
  };
  return {
    ...parts,
    destroy() {
      for (const element of Object.values(parts)) element?.remove();
    },
  } as SceneFrame<Text>;
}
