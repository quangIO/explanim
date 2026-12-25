import type { SceneCtx } from '../core/types.js';
import { svgEl } from '../core/dom.js';
import { createLabel, createLabeledBox, createArrow } from './diagram.js';
import { createSceneFrame, type SceneFrameTheme, type SceneText } from './sceneFrame.js';
import { bindSlide } from './storySlide.js';
import { reveal as scheduleReveal } from '../motion/reveal.js';

export interface StoryTheme {
  frame: SceneFrameTheme;
  labelClass: string;
  boxClass: string;
  arrowClass: string;
  smallClass?: string;
  card?: { titleOffset: number; withSubtitleOffset: number; subtitleOffset: number };
}
/** A project supplies its brand once; every scene shares the same construction
 * and retained handles. No domain terms, secondary clock, or automatic layout. */
export function createStory(theme: StoryTheme) {
  const label = (
    mount: SVGElement,
    x: number,
    y: number,
    value: string,
    cls = '',
    anchor = 'start',
  ) =>
    createLabel(mount, {
      x,
      y,
      text: value,
      attributes: { class: `${theme.labelClass} ${cls}`, 'text-anchor': anchor },
    });
  const card = (
    mount: SVGElement,
    x: number,
    y: number,
    w: number,
    h: number,
    title: string,
    sub = '',
    kind = '',
  ) => {
    const offsets = theme.card ?? { titleOffset: 7, withSubtitleOffset: -6, subtitleOffset: 22 };
    const component = createLabeledBox({
      mount,
      bounds: { x, y, w, h },
      attributes: { 'data-layout-box': w < 60 ? 5 : 12 },
      outline: { class: `${theme.boxClass} ${kind}` },
      labels: [
        {
          key: 'title',
          x: w / 2,
          y: h / 2 + (sub ? offsets.withSubtitleOffset : offsets.titleOffset),
          text: title,
          attributes: { class: `${theme.labelClass} ${kind}`, 'text-anchor': 'middle' },
        },
        ...(sub
          ? [
              {
                key: 'subtitle',
                x: w / 2,
                y: h / 2 + offsets.subtitleOffset,
                text: sub,
                attributes: {
                  class: `${theme.labelClass} ${theme.smallClass ?? ''}`,
                  'text-anchor': 'middle',
                },
              },
            ]
          : []),
      ],
    });
    return {
      ...component,
      title: component.part('title'),
      subtitle: sub ? component.part('subtitle') : undefined,
    };
  };
  return {
    slide: bindSlide(theme.frame),
    frame(ctx: SceneCtx, chapter: SceneText, title: SceneText, caption: SceneText) {
      return createSceneFrame({ mount: ctx.stage.dom, theme: theme.frame, chapter, title, caption })
        .caption;
    },
    group(ctx: Pick<SceneCtx, 'stage'>, hidden = false) {
      const g = svgEl('g');
      if (hidden) g.style.opacity = '0';
      ctx.stage.svg.append(g);
      return g;
    },
    label,
    card,
    box(
      mount: SVGElement,
      x: number,
      y: number,
      w: number,
      h: number,
      title: string,
      sub = '',
      kind = '',
    ) {
      return card(mount, x, y, w, h, title, sub, kind).outline;
    },
    arrow(
      mount: SVGElement,
      x1: number,
      y1: number,
      x2: number,
      y2: number,
      kind = '',
      caption = '',
    ) {
      const arrow = createArrow({
        mount,
        from: { x: x1, y: y1 },
        to: { x: x2, y: y2 },
        attributes: { class: `${theme.arrowClass} ${kind}` },
      });
      if (caption)
        label(
          mount,
          (x1 + x2) / 2,
          (y1 + y2) / 2 - 16,
          caption,
          `${theme.smallClass ?? ''} ${kind}`,
          'middle',
        ).setAttribute('data-border-clearance', '6');
      return arrow;
    },
    reveal(ctx: SceneCtx, element: HTMLElement | SVGElement, at?: gsap.Position) {
      scheduleReveal(ctx.tl, element, { at, reduced: ctx.reduced });
    },
  };
}
