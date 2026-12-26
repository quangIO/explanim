# Design and authoring

Start with what the audience can see. Give a beat one operation and a reason to perform it. In the [sine lesson](../example/main.ts), the two dots line up before the first movement. As the radius turns, the dashed line lets the viewer check that the heights stay equal.

For the full end-to-end authoring workflow, including storyboarding, narration alignment and verification checklists (also formatted for coding agents), see [SKILLS.md](../SKILLS.md).

## Write the story

A clear diagram cannot rescue a steep leap in logic. Shape the script before writing SVG:

- **Open familiar, close the loop:** Start with a question the viewer already recognizes, park it while solving the main problem, then bring both together at the end.
- **Let each scene ask for the next:** Show the simpler attempt breaking before introducing the next trick. End each scene on the question the following scene opens by testing.
- **Give "why" before "how":** State why each constraint, bound, or safeguard exists before explaining the mechanics.
- **Bridge every change in encoding:** Whenever a view shifts representation (dimensions, axes, orientation, or abstraction), add a brief transition or beat showing it is the same data.
- **Trim unessential numbers:** Keep the anchor numbers the story depends on and tiny illustrative numbers readers can follow in their head. Drop incidental counts, version tags and sizes, and avoid reading two long numbers back-to-back in one sentence.
- **Keep labels honest and unambiguous:** Label every axis for the quantity plotted along it, note dataset switches, match quantifiers to what is drawn, and avoid reusing one symbol or label for two unrelated meanings.
- **Check analogies and test on a cold reader:** Verify references against primary sources and state clearly where an analogy ends. Before final recording, have someone read only the spoken lines and brief visual notes without your background doc to catch missing stepping stones.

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

The default theme uses Jost with tabular figures. Use `--ink` for the premise, `--muted` for context, `--cool` for stable geometry and `--accent` for what changes. Keep text, position or shape as a second cue. Every tone is light enough for small type on the black stage, so make a label quieter with `--muted` or `--faint` and not with opacity. Lines take their weight from `--stroke-thin`, `--stroke-base` and `--stroke-strong`. Override the custom properties in a stylesheet loaded after the theme. Define shared tokens on `:root` so transition copies and printed pages inherit them too.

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

## Draw a scene

Use `scene` when a slide holds several objects. Draw everything once with the builder `s`. Return what moves on the way to each stop, under the names from `beats`.

```ts
import { scene } from 'explanim';

const shelf = scene(
  'shelf',
  {
    title: 'One record grows',
    caption: 'Three records sit side by side.',
    beats: {
      grow: { caption: 'B takes more room, so C slides right.' },
      explain: { caption: 'Nothing about C itself has changed.' },
    },
  },
  (s) => {
    const cells = s.strip(s.safe.align({ w: 720, h: 72 }), {
      cells: { a: { label: 'A' }, b: { label: 'B', tone: 'accent' }, c: { label: 'C' } },
    });
    const state = s.state({ b: 240 }, ({ b }) => cells.update({ b: { width: b } }));

    // C ends up 80 units to the right. The note waits for it there.
    const landing = cells.cell('c').shift(80, 0);
    const note = s.text('same size, new offset', { below: landing, gap: 72, tone: 'muted' });
    const pointer = s.arrow(note, landing);
    return {
      grow: () => state.to({ b: 320 }),
      explain() {
        s.show(note);
        s.draw(pointer);
      },
    };
  },
);
```

A move named `start` plays whenever the audience arrives at the slide. Every other move plays toward the stop of the same name. `caption`, `chapter` and `heading` are optional. `heading` replaces the title above the diagram, or hides it when set to `false`.

`scene` uses the editorial frame. `cinemaScene` keeps a quiet heading and runs the caption along the bottom, as in a video. `bareScene` leaves the whole stage to the diagram. Bind your own layout with `bindScene(theme.frame)`.

### Parts

| Method                                            | Draws                                                                                              |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `text`, `rect`, `circle`, `line`, `path`, `group` | One SVG element in the theme's tones and stroke weights                                            |
| `dot`, `brace`, `ripple`                          | A labeled point, a bracket over a range, an expanding ring                                         |
| `arrow`                                           | A connector that stops at borders. Level or upright where its ends overlap                         |
| `shift`                                           | A level offset callout between two rows, with dashed plumb drops and label                         |
| `strip`                                           | Cells that share borders and stay packed while `update` changes their size                         |
| `track`                                           | A number line (`mark`, `tick`, `span`). Pass `labelCarry` to carry its name                        |
| `plot`                                            | Two scales with axes (`title`, `note`, `labelCarry`). `bar`, `band` and windowed `step` (`.slice`) |
| `image`                                           | Embeds a raster or SVG image with `fit` (`'contain'`, `'cover'`, `'fill'`) and optional `radius`   |
| `table`                                           | HTML rows that wrap their text. `row(id)` can be the end of an arrow                               |
| `code`                                            | Syntax-highlighted code block with line numbers, timeline `focus`, `update`, and `diff` helpers    |

Groups have the same methods, so a component is a function that takes a group. Handles repaint with `tone`, move with `at` and take any SVG attribute through `attr`.

`explanim/math` adds three helpers. ``mathLabel(s, String.raw`\Delta = 5`)`` typesets a formula with the same kind of handle. ``richLabel(s, String.raw`shift $\Delta$`)`` sets words and math on one baseline (both accept `carry`; `richLabel` also accepts `baseline: 'central'`). ``richCaption(String.raw`Shift by $\Delta$`)`` typesets math inside a caption and keeps a plain reading for subtitles.

### Layout

`s.safe` is the area the frame leaves free, `s.stage` the whole stage and `s.titleBaseline` the baseline of the frame's title line (for aligning `fixed: true` corner labels beside the heading). Divide a region with `cols` and `rows`, mixing stage units and `'1fr'` shares, then refine it with `pad`, `align` and `shift`. `lerpRegion(from, to, t)` interpolates between two rectangles. Shared spacing constants `GUTTER`, `BELOW_AXIS`, `SMALL` and `linesAway` match the metrics used by `track` and `plot`. A region is a plain rectangle with `left`, `right`, `top`, `bottom`, `cx` and `cy`, ready for any drawing method or raw SVG. `region(rect)` makes one from your own numbers.

`s.row` and `s.col` stack finished parts by their measured size. `s.place(note, { above: dot, gap: 8 })` puts one part next to another. The sides are `above`, `below`, `leftOf`, `rightOf` and `in`. `text` takes the same options directly, plus `maxWidth` and `lineHeight` for automatic `<tspan>` wrapping.

### Motion

`show`, `hide`, `fade`, `draw` and `tween` run in sequence. Start them together inside `s.parallel(() => { … })`, or a moment apart with `s.stagger(0.1, items, (item) => s.show(item))`. Each accepts `duration`, `ease`, `delay` and a GSAP position as `at`. A part whose first command is `show` stays hidden until then. `draw` traces a line or an arrow from its start and plays a ripple once.

Use `s.indicate(target, { scale, tone })` for a brief attention pulse without shifting layout. Use `s.camera.set(...)`, `s.camera.to({ x, y, zoom })` (or `{ focus: target, padding }`), and `s.camera.reset()` to pan and zoom the SVG viewBox and world-anchored DOM layers (and invoke `Primitive.project(cam)` on mounted primitives). Set `transition` on a scene (`'auto'`, `'cut'`, `'fade'`, `'fade-black'`, `'slide'`, `'wipe'`, or `{ kind, duration }`) to override the automatic handoff.

For vertical or square videos, import `STAGE_PRESETS`, `portrait`, `square`, `portraitScene`, or `squareScene` from `explanim` and pass `size: STAGE_PRESETS.portrait` (or `.square`) to `present` or `mountDeck`.

Use `s.state` for anything computed. It draws the opening values at once and again on every frame of a `to`, so related parts cannot drift apart.

`s.ctx` is the slide underneath, with its raw layers, timeline and cleanup. Any GSAP plugin runs on the same clock once you register it.

```ts
import { gsap } from 'gsap';
import { MorphSVGPlugin } from 'gsap/MorphSVGPlugin';
import { bareScene } from 'explanim';

gsap.registerPlugin(MorphSVGPlugin);

const bend = bareScene('bend', { title: 'Bend a line', beats: { turn: {} } }, (s) => {
  const line = s.path('M400,360L880,360');
  return { turn: () => s.tween(line, { morphSVG: 'M400,360L640,160L880,360', duration: 1 }) };
});
```

## Coordinate multiple objects

`slide` also takes `setup`, an array of `beats` and one `animate` callback. Choose it over `scene` when every stop applies the same operation to different data. The array rows carry an `id` and that data. Both forms are available on `createStory(theme).slide` for a custom theme.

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

Whatever two neighboring slides draw in the same place, with the same look, holds still while the rest changes around it. That takes no extra work. Draw a shared row or legend with one function, and let the second slide open on the last picture of the first.

For something that moves, use `carry(element, 'sample')` on both sides of a handoff. Match the outgoing and incoming values, geometry, opacity and paint. The transition can preserve one copy of identical ink. Put changing annotations outside that subtree. Use `source` when one value supplies another object and `connector` for an arrow whose endpoints follow two moving anchors. Use `morph` for a line or outline that changes shape on the way. A graph, which is a line of straight pieces that never turns back, bends place by place. Its steps stay upright and a dot on it stays on it. In a scene, pass `carry: 'sample'` or `carry: { key: 'curve', morph: true }` while drawing.

To move the camera into part of a diagram, frame that part with a rectangle, and frame the next scene with the same one.

```ts
const frame = { fill: 'none', stroke: 'good', carry: { key: 'window', zoom: true } } as const;

// On the overview, around the region to inspect next.
plot.rect(plot.band(from, to), frame);
// In the next scene, around everything that the window contains.
s.rect(s.safe, frame);
```

The overview magnifies until the first rectangle fills the second, and the next scene grows inside it. Going back flies out again. Lines and dots keep their weight, labels and arrows fade while the camera moves, and the camera holds on to any dot that is carried through the window. Pass `fixed: true` to a group that should stay put, such as a legend. The flight takes `TRANSITION_DURATION.zoom` seconds (1.8), while a carried handoff takes `TRANSITION_DURATION.carry` (0.8). Subtract `ZOOM_OVERHEAD` from the preceding `hold` when matching pre-recorded narration.

Use `entry: { from, animate }` to continue the previous slide's final state into a new operation. A direct jump lands on the completed opening. With `from: '*'` the opening plays on every arrival, whichever slide came before. `withPresenterStops(scene, [0, 2, 4])` groups familiar moves into fewer pauses while preserving their timing. Include both endpoints.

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

### Lint a deck

The inspector's **Lint this stop** outlines anything a viewer would trip over. To check a whole deck, including the frames in between, run the same rules from Node.

```js
import { auditDeck, formatAudit } from 'explanim/audit';

console.log(formatAudit(await auditDeck()));
```

`auditDeck` takes the same `url`, `root` and `scene` as `renderVideo`. Each stop in the result carries its `issues`, the `density` of text and marks on the stage, and `motion`, the largest share of the stage that changes within a quarter of a second. To save a contact gallery of every stop or inspect every handoff frame, run `node scripts/preview.mjs --root <dir> --out <dir>` or `node scripts/handoffs.mjs --root <dir> --out <dir>` (or import `renderPreviews` and `captureHandoffs` from `explanim/render`).

### Align recorded narration

Import `parseScript`, `planNarration`, `findSpeechOverlaps`, `formatTimingModule` and `narrationSubtitles` from `explanim/narration` to align `scene/beat = Some [cue]text.` scripts against measured pause intervals and `measureVideoTiming` output without coupling the deck to a specific TTS backend. Use `probeAudioDuration`, `detectSilences`, and `measureClip` to inspect recorded takes via FFmpeg, `importWordAlignment` and `cueTimesFromWords` to read Whisper-style word-level JSON timestamps, and `assembleNarration` to place clips on exact timestamps with an optional looped music bed and EBU R128 `loudnorm`.

### Extras and icons

Optional diagram helpers live outside the core canvas in `explanim/extras` and `explanim/icons` so simple decks stay small:

- `drawIcon` and `ICONS` (`explanim/icons`): 14 theme-styled line icons centered on `(0, 0)` (`chat`, `music`, `coffee`, `phone`, `server`, `database`, `file`, `folder`, `book`, `search`, `lock`, `check`, `warning`, `clock`).
- `seededRandom`, `placeInBox` and `scatterPoints`: deterministic, non-overlapping 2D point sampling and padded panel projection.
- `createBookSpine`, `packSpans`, `createBookmark` and `createPatternBar`: variable-width book spines, notched ribbon pins and rigid 1D alignment templates.
- `createPairedTracks`: two vertically aligned comparison tracks with an optional zoomable window frame and a hollow-to-solid target marker.

| Finding                                                       | Rules                                          |
| ------------------------------------------------------------- | ---------------------------------------------- |
| Text that collides, is crossed by a line or is cut by an edge | `text-overlap`, `struck-text`, `overflow`      |
| A box that cannot hold its label, a stroke scaled out of true | `box-clip`, `border-stretch`                   |
| A carried object with no partner or with different paint      | `continuity`                                   |
| Borders and rules that add clutter                            | `border-clearance`, `double-border`, `divider` |
| Lines and neighboring labels that are almost straight         | `misaligned`                                   |
| Text or marks that fade into what is behind them              | `contrast`, `faint-mark`                       |
| Type that is hard to read                                     | `font-size`, `raw-math`                        |
| Phrases joined with a dot or a dash                           | `dot-separator`, `em-dash`                     |
| Too much to read, or too little time                          | `wall-of-text`, `reading-pace`                 |
| A move that shows nothing, or changes a third of the stage    | `still-motion`, `busy-motion`                  |

The first three rows are errors, the rest warnings. To accept a finding, name its rule on the element with `data-audit-ignore="raw-math"`.
