import { createOverlay } from './overlay.js';
import { carry } from '../core/continuity.js';

export type SceneTextRole = 'chapter' | 'title' | 'caption';
export type SceneText = string | { text: string } | { html: string };
export interface SceneFrameTheme {
  layout: { x: number; width: number; chapterY: number; titleY: number; captionY: number };
  classes?: Partial<Record<SceneTextRole, string>>;
  styles?: Partial<Record<SceneTextRole, Partial<CSSStyleDeclaration>>>;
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

/** One brand/layout preset, many scenes. Literal strings are never HTML.
 * Owns only these three elements; diagram layout and timeline stay with author. */
export function createSceneFrame({
  mount,
  theme,
  chapter,
  title,
  caption,
}: {
  mount: HTMLElement;
  theme: SceneFrameTheme;
  chapter: SceneText;
  title: SceneText;
  caption: SceneText;
}) {
  const { x, width, chapterY, titleY, captionY } = theme.layout;
  if (![x, width, chapterY, titleY, captionY].every(Number.isFinite) || width <= 0)
    throw new Error('Scene frame needs finite positions and a positive width');
  const make = (role: SceneTextRole, y: number, value: SceneText) => {
    const content = typeof value === 'string' ? { text: value } : value;
    const element = createOverlay({
      mount,
      x,
      y,
      width: role === 'chapter' ? undefined : width,
      className: theme.classes?.[role],
      ...content,
    });
    Object.assign(element.style, theme.styles?.[role]);
    return markSceneText(element, role);
  };
  const chapterElement = make('chapter', chapterY, chapter),
    titleElement = make('title', titleY, title),
    captionElement = make('caption', captionY, caption);
  return {
    chapter: chapterElement,
    title: titleElement,
    caption: captionElement,
    destroy() {
      chapterElement.remove();
      titleElement.remove();
      captionElement.remove();
    },
  };
}
