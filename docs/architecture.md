# Architecture

A slide describes what changes. A visual owns the nodes that show it. The deck decides when to build, play, seek and dispose. This separation lets keyboard input, presenter controls, direct links and print use the same storyboard.

## Source map

| Directory under `src/` | Responsibility                                                                                |
| ---------------------- | --------------------------------------------------------------------------------------------- |
| `core/`                | Scene contracts, stage, GSAP clock, navigation, resource lifecycle                            |
| `core/transition/`     | Capture visible objects, compare SVG paint, hold a frame during setup and play the handoff    |
| `authoring/`           | `createSlide`, the scene builder, storyboard composition, diagram components and layout       |
| `motion/`              | Model interpolation, label copies, path motion, reveals and presenter stops                   |
| `theme/`               | Editorial, cinema, portrait and square frames, dark and light tokens, local fonts             |
| `svg/`                 | Specialized widgets built on `BasePrimitive`                                                  |
| `extras/`              | Optional icons, scatter helpers, book spines, bookmarks, pattern bars and paired tracks       |
| `math/`                | TeX rendering, fitting and semantic equation motion                                           |
| `presentation/`        | Fitting, presenter, print, pen, video and remote clients                                      |
| `relay/`               | Node adapters for remote control, Vite, FFmpeg/PDF export, previews, narration, audit and CLI |
| `devtools/`            | Development-only inspector, overlays and the lint rules                                       |
| `integrations/`        | Optional Three.js and MapLibre adapters                                                       |

The entry points are listed in `package.json`. Keep core imports inside core except for GSAP. The example consumes the public API. Keep lesson content, assets and layout decisions with their author. Move a component into the library when its inputs can express a second use without branching on a slide ID.

## Playback and ownership

`slide` binds the editorial frame to the same builder as `createStory(theme).slide`. The builder turns named targets or custom animation rows into `createSlide` beats. A numeric target uses the same model motion as a custom slide. `scene` runs its drawing function as the slide's `setup` and turns the returned moves into beats. All of them keep the definition reusable. The deck calls `scene.instantiate()` when provided, then indexes scene and beat names for navigation. Implement that factory on a custom scene if it stores mutable state across builds.

The active scene builds a paused GSAP timeline with a label per stop. Forward navigation plays the interval between labels. A repeated advance first completes the current interval. Backward navigation rebuilds and replays forward so that a callback only needs to describe one direction.

During an asynchronous build, a temporary overlay holds the previous frame. The incoming stage remains measurable. The transition takes ownership of the copies once the new state is ready. Finishing or interrupting the transition restores the original layers, including their previous inline opacity.

A primitive implements `build()`, `initial()` and `render()`. Its `to()` returns a tween for the slide timeline. Call `super.destroy()` in an override and clear any retained node references before remounting. The slide owns resource cleanup. Use `ctx.signal` for cancellable work.

## Frame-by-frame rendering

The Node entry `explanim/render` opens `?view=render` in Chromium. The browser builds each scene once on a paused timeline. It advances to successive frame times and requests a fixed number of copies or an automatic pause. Holds and quiet zero-activity intervals reuse the previous image via `{ repeat }` events. Scene handoffs use the same transition code as live playback (or a per-scene `transition` override). Multi-scene decks render across separate Chromium processes sharing one Vite server, optionally reusing SHA-256-keyed segments from `cacheDir`, then concatenate without re-encoding before moving the finished file into place.

`relay/page.ts` owns the browser and yields one stream of frames, cues, handoffs and stops. The video, the timing measurement and the audit each read that stream, so a stop means the same thing in all three.

At each beat, the browser reports the subtitle override or reads the caption's visible text. Node records the frame number of each change and estimates reading time once per cue. Automatic pauses account for the frames already shown since that change. The same estimates divide the final interval between cues. SRT, WebVTT and the selectable MP4 track share those boundaries. FFmpeg copies the encoded video stream when adding the track.

## Audit

`explanim/audit` injects `devtools/audit.ts` into the export view. The module has no imports and only reads element geometry and computed paint, so it works on any deck, however it was drawn. The inspector runs the same rules on the current stop. Screenshots taken during each move show how much of the stage changed between two samples.

## Builds

The development server resolves the example to the live source. The production build emits native ESM and declarations, copies CSS and fonts alongside them, then checks the example as a package consumer. The public entry points keep math, specialized SVG widgets, the relay and optional renderers out of an ordinary slide bundle.

Math and SVG widgets load their own styles when you import them. The math entry uses the MathJax TeX SVG font. The Vite config resolves MathJax's default font to the same face to avoid bundling a second set of glyphs.

When using the optional adapters in another project, install the corresponding peer dependency (`three` or `maplibre-gl`). TypeScript users of Three.js also need `@types/three`. Supply your own map data and attribution.

## Checks

- `pnpm test` covers lifecycle, pacing, annotations, presenter state, video, the remote protocol and module boundaries.
- `pnpm build` checks emitted declarations with a separate TypeScript configuration. It also builds the example against the package exports.
- `pnpm check:motion` plays a separate set of fixtures with different geometry and typography. It samples text alignment, opacity, path movement, equation layout and retained SVG identity.
- `pnpm check:browser` runs after a build. It adds independent decks, async cancellation, interrupted navigation, scene layout and arrivals, development inspector isolation, the production example, print pages and local remote pairing. It breaks every lint rule once to confirm that the audit notices, then audits the example.
- `pnpm check` runs the full sequence. Run `pnpm format` to apply the shared formatter.

Browser tests use temporary loopback servers. Provide a Chrome executable with `CHROME_BIN` or install the matching Chromium build with Playwright.
