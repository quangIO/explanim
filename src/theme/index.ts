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
