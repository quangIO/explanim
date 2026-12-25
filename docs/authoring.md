# Design and authoring

Start with what the audience can see. Give a beat one operation and a reason to perform it. In the [sine lesson](../example/main.ts), the two dots line up before the first movement. As the radius turns, the dashed line lets the viewer check that the heights stay equal.

## Lay out the stage

The default stage is 1280 × 720 logical units. The canvas, SVG and HTML layers scale together. Presentation controls sit outside those layers so their hit areas stay usable on small screens.

`createStory(editorial)` pairs a reusable layout with `explanim/theme.css`. The chapter, title and caption share a 96-unit left margin. Place the diagram below the caption. Reserve enough space for the longest label and for the whole path of a moving value. If you change the aspect ratio, give the story a matching layout.

```ts
import { createStory, editorial } from 'explanim';

const story = createStory({
  ...editorial,
  frame: {
    ...editorial.frame,
    layout: { x: 64, width: 832, chapterY: 36, titleY: 68, captionY: 144 },
  },
});
```

The default theme uses Jost with tabular figures. Use `--ink` for the premise, `--muted` for context, `--cool` for stable geometry and `--accent` for what changes. Keep text, position or shape as a second cue. Override the custom properties in a stylesheet loaded after the theme. Define shared tokens on `:root` so transition copies and printed pages inherit them too.

## Describe a sequence

Use [`slide`](../example/main.ts) for a diagram driven by a number or a group of numbers. Set `initial` to the opening value. In `draw(svg)`, build the elements and return a function that updates them. Explanim calls it immediately with the opening value and on each animation frame.

The keys in `beats` are the presenter stops, in declaration order. The opening is always `start`. Use descriptive names such as `peak` or `step2`. JavaScript reorders integer keys, so the slide rejects them.

A target can change one or more fields. TypeScript infers the allowed fields from `initial` and the renderer always receives the complete state. Here the point moves horizontally, then vertically while keeping its new horizontal position.

```ts
import { slide, svgEl } from 'explanim';

const cursor = slide({
  id: 'cursor',
  chapter: 'Coordinates',
  title: 'Move one axis at a time',
  caption: 'Start at the top left.',
  initial: { x: 160, y: 300 },
  draw(svg) {
    const point = svgEl('circle', { r: 16, fill: 'var(--accent)' });
    svg.append(point);
    return ({ x, y }) => point.setAttribute('transform', `translate(${x} ${y})`);
  },
  beats: {
    across: { to: { x: 960 }, caption: 'Only x changes.' },
    down: { to: { y: 560 }, caption: 'Only y changes.', duration: 0.8 },
  },
});
```

Each beat can set `duration` in seconds and a GSAP `ease`. Model moves default to 1.2 seconds with `sine.inOut` easing. A beat can replace the caption with plain text, clear it with `''` or leave it alone by omitting the field. Use `notes` for the presenter.

Video pauses follow reading time. Add `hold` to fix a pause in seconds. The opening and each beat can set `subtitles` to a string, an array of successive cues or `false`. Omit it to use the visible caption. The [subtitle guide](presentation.md#subtitles) covers timing and export.

Pass the slide itself to `deck.goTo(cursor, 'down')` or `deck.link(cursor, 'across')` to get completion for its beat names. A string ID or numeric index also works for dynamic navigation.

## Coordinate multiple objects

Use the same `slide` function with `setup`, an array of `beats` and a shared `animate` callback when a beat needs several actions. The array rows carry an `id` and your own data. Both forms are available on `createStory(theme).slide` for a custom theme.

1. In `setup({ stage, motion })`, create the visuals and return their handles. `motion.model(initial, render)` draws the opening state immediately. Derive dependent positions from that state. Round only the displayed value.
2. In `animate(model, stop, motion)`, schedule the move for one row. Explanim calls this function for every row while building the timeline. Do asynchronous work in `setup`.
3. As the presenter advances, the deck plays one interval at a time. A backward step or a nonadjacent jump rebuilds the slide and replays callbacks from the opening. Keep setup deterministic.

Moves run in sequence by default. For example, to reveal a label as a cursor moves, group both commands inside `animate`.

```ts
motion.parallel(() => {
  model.cursor.to({ x: stop.x });
  motion.reveal(model.label);
});
```

The group starts at the current end of the timeline. The longest move sets the next start. An explicit `at` overrides the group position. Moves on the same model or path must run in order without overlap. Combine simultaneous changes to one model in a single call such as `point.to({ x, y })`.

## Custom slides

Use `createSlide` for a custom layout, a handoff or different operations at each stop. Each beat supplies its own synchronous `animate(ctx, model)`. Use `ctx.motion` or compose directly on `ctx.tl`. A beat's optional `enter(ctx, model)` runs during playback. If a beat supplies a caption, provide a slide-level selector such as `caption: model => model.frame.caption`. The selector runs once after setup.

Slide-bound motion uses the slide clock and respects reduced motion. Calling `.to()` or `motion.reveal()` schedules the action and returns `void`. A reveal hides the element immediately until its entrance. `motion.copyText()` returns the visible handles `element` and `ink`. The slide owns cleanup. For direct control over tweens and disposal, import the standalone helpers from `explanim/motion`.

Use `ctx.own(component)` for a component with a `destroy()` method, or `ctx.onCleanup(fn)` to release a subscription. Cleanup runs in reverse order. Async work can use `ctx.signal` to stop when a build is discarded.

### Keep labels stable

Use `createRetainedSvg` when a diagram changes repeatedly. Create keyed children once. Patch text and geometry on those children. Give the wrapper a single owner for opacity, and initialize delayed content hidden. Text can follow a sibling rectangle with `textBox`.

```ts
const reading = ctx.own(
  createRetainedSvg({
    mount: ctx.stage.svg,
    nodes: {
      cell: {
        tag: 'rect',
        attributes: { x: 96, y: 280, width: 160, height: 72, fill: 'var(--surface)' },
      },
      value: {
        tag: 'text',
        text: '?',
        attributes: { fill: 'var(--ink)', 'font-size': 32 },
        textBox: { box: 'cell' },
      },
    },
  }),
);
ctx.tl.call(() => reading.update('value', { text: '22 °C' }));
```

For rows use `createCellStrip`. Omit `valueY` for automatic centering or supply a baseline. Use `copyText` to move a value between two SVG labels. The copy reads the source at departure and publishes the result on landing.

### Carry an object between slides

Use `carry(element, 'sample')` on both sides of a handoff. Match the outgoing and incoming values, geometry, opacity and paint. The transition can preserve one copy of identical ink. Put changing annotations outside that subtree. Use `source` when one value supplies another object and `connector` for an arrow whose endpoints follow two moving anchors.

Use `entry: { from, animate }` to continue the previous slide's final state into a new operation. A direct jump lands on the completed opening. `withPresenterStops(scene, [0, 2, 4])` groups familiar moves into fewer pauses while preserving their timing. Include both endpoints.

### Typeset equations

Import `mathFrame`, `createSlideMath`, `setMath` or `bindSvgMath` from `explanim/math`. The renderer bundles TeX glyph paths locally. Keep semantic keys stable only for terms with the same meaning. Give substitutions explicit source and target identities.

```ts
const frames = ['x', '4'].map((value) => mathFrame((term) => term('input', value) + '+1'));
const equation = await createSlideMath(ctx, {
  frames: frames.map(({ tex }) => ({
    x: 96,
    y: 280,
    width: 600,
    height: 120,
    rows: [{ role: 'main', tex, y: 0, height: 120, fontSize: 48 }],
  })),
});
```

Call `equation.move(0, 1, 0.7)` in the substitution beat. The helper measures the rows after fonts load and registers disposal with the slide. For a custom timeline use `createMathSequence` directly. Treat rich HTML and TeX as trusted author content. Pass plain strings to frame helpers for literal text.

## Review the motion

Check the opening, the most crowded beat and the end. Play forward at normal speed, interrupt the movement, then replay and go backward. Watch the actual handoff for a flash, a second copy, a detached label or a brief blank stage. Repeat in reduced motion. On the Vite development server, `?debug=1` exposes the timeline, frame stepping, geometry, transition decisions and an exportable report.
