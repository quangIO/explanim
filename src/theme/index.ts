import type { StoryTheme } from '../authoring/story.js';

/** Typography and gutters for the default 1280 × 720 stage. Pair with explanim/theme.css. */
export const editorial = {
  frame: {
    layout: { x: 96, width: 1088, chapterY: 66, titleY: 102, titleBaseline: 151, captionY: 180 },
    classes: { chapter: 'story-chapter', title: 'story-title', caption: 'story-caption' },
  },
  labelClass: 'story-label',
  smallClass: 'small',
  boxClass: 'story-box',
  arrowClass: 'story-arrow',
} satisfies StoryTheme;

/** A quiet heading, the whole width for the diagram, and narration along the bottom edge. */
export const cinema = {
  ...editorial,
  frame: {
    layout: { x: 80, width: 1120, chapterY: 14, titleY: 36, titleBaseline: 59, captionY: 642 },
    classes: { chapter: 'story-chapter', title: 'story-heading', caption: 'story-subtitle' },
  },
} satisfies StoryTheme;

/** Vertical 9:16 layout matching `STAGE_PRESETS.portrait` (720 × 1280). */
export const portrait = {
  ...editorial,
  frame: {
    layout: { x: 56, width: 608, chapterY: 64, titleY: 96, titleBaseline: 138, captionY: 1120 },
    classes: editorial.frame.classes,
    styles: {
      title: { fontSize: '42px' },
      caption: { fontSize: '23px', textAlign: 'center' },
    },
  },
} satisfies StoryTheme;

/** Square 1:1 layout matching `STAGE_PRESETS.square` (1080 × 1080). */
export const square = {
  ...editorial,
  frame: {
    layout: { x: 72, width: 936, chapterY: 56, titleY: 90, titleBaseline: 134, captionY: 964 },
    classes: editorial.frame.classes,
    styles: {
      title: { fontSize: '48px' },
      caption: { fontSize: '24px' },
    },
  },
} satisfies StoryTheme;
