# Explanim

Explanim is a TypeScript framework for animated technical explanations. Write a sequence of named beats, then present it live or render the same sequence as a subtitled video.

Each slide has a GSAP timeline. Step forward, replay a change, or jump to a beat while HTML, SVG and canvas stay aligned.

![Two points share a height as the radius turns and the sample moves along a sine wave](docs/example.png)

## Run the example

Use Node.js 22.14 or later and pnpm 12. The repository pins the pnpm version in `package.json`. CI runs on Node.js 26.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open the URL printed by Vite. Press **→** to turn the radius, **←** to step back, or click a segment to jump. Press **?** for shortcuts. Open `/?debug=1` during development to scrub the timeline and inspect geometry.

Start in [example/main.ts](example/main.ts). Four stops supply the angles and captions. [example/wave.ts](example/wave.ts) draws the circle and curve once, then moves both dots from the same angle. Change a stop and the diagram follows.

## Write a slide

Use the [example host](example/index.html) and replace its `main.ts` with this small slide.

```ts
import { present, slide, svgEl } from 'explanim';
import 'explanim/theme.css';

const travel = slide({
  id: 'travel',
  chapter: 'Position',
  title: 'Move a point',
  caption: 'The point starts on the left.',
  initial: 160,
  draw(svg) {
    const point = svgEl('circle', { cy: 360, r: 24, fill: 'var(--accent)' });
    svg.append(point);
    return (x) => point.setAttribute('cx', String(x));
  },
  beats: {
    center: { to: 640, caption: 'The point is halfway across the stage.' },
    right: { to: 1120, caption: 'The point reaches the right side.' },
  },
});

const session = await present(travel, { hot: import.meta.hot });
```

`draw` builds the diagram once per playback and returns the function that updates it. Add another named target to `beats` to move the point again. Explanim handles the timeline, captions and cleanup.

The opening beat is `start`. Use `await session?.deck.goTo(travel, 'center')` to jump to the middle. TypeScript suggests the beat names from `travel`. The same stop opens at `#s0.1`.

See [authoring](docs/authoring.md#describe-a-sequence) for multiple values, custom motion and per-beat callbacks.

When a slide holds several objects, use `scene`. It hands you a builder for the parts and their layout, and you return what moves toward each stop.

```ts
import { present, scene } from 'explanim';

const shelf = scene(
  'shelf',
  {
    title: 'One record grows',
    caption: 'Three records sit side by side.',
    beats: { grow: { caption: 'B takes more room, so C slides right.' } },
  },
  (s) => {
    const cells = s.strip(s.safe.align({ w: 720, h: 72 }), {
      cells: { a: { label: 'A' }, b: { label: 'B', tone: 'accent' }, c: { label: 'C' } },
    });
    const state = s.state({ b: 240 }, ({ b }) => cells.update({ b: { width: b } }));
    return { grow: () => state.to({ b: 320 }) };
  },
);

await present(shelf);
```

[Draw a scene](docs/authoring.md#draw-a-scene) lists the parts and shows how to arrange them.

## Render a video

Run `pnpm video` to render the sine lesson to `media/sine.mp4` at 1080p and 60 fps, with selectable subtitles and matching `sine.srt` and `sine.vtt` files. The package also installs an `explanim` CLI (`init`, `render`, `pdf`, `timing`, `audit`, `preview`, `handoffs`) and exports `.mp4`, `.webm`, `.mov`, `.gif` (with optional transparency), vector PDFs, and chapter metadata. This uses local Chrome or Playwright Chromium and FFmpeg with `libx264`. The renderer starts Vite for you.

For your own presentation, run [a Node script](example/render.mjs) from the project root.

```js
import { renderVideo } from 'explanim/render';

await renderVideo({ output: 'media/lesson.mp4', width: 1920, fps: 60 });
```

Subtitles follow the visible caption by default. Give a beat its own `subtitles` for narration. The longer cue gets more time. The video pauses just long enough to finish reading after the move.

```ts
const peak = {
  to: 90,
  caption: 'Maximum height',
  subtitles: ['The radius now points straight up.', 'Sine reaches one.'],
};
```

Pass `quality: 'preview'` for a quick look at the timing. Set `duration` to change the motion. Set `hold` to fix the pause in seconds, including `hold: 0` to move straight on. Cues retime automatically. The interactive deck still waits for the presenter. See [video export](docs/presentation.md#export-an-mp4) for setup and [subtitle options](docs/presentation.md#subtitles) for timing.

## Use the package

The library targets ESM projects with a Vite-compatible browser build. Download the `.tgz` from a GitHub release or run `pnpm pack` to build it locally. Install the tarball from another project with `pnpm add /path/to/explanim-0.1.0.tgz`. The example uses the package name in both development and production.

| Import                                  | Purpose                                                                 |
| --------------------------------------- | ----------------------------------------------------------------------- |
| `explanim`                              | Slide and scene authoring, motion, presentation and the frame presets   |
| `explanim/theme.css`                    | Black stage, local Jost fonts, diagram colors and type                  |
| `explanim/core`, `explanim/stage.css`   | Low-level deck, stage, geometry types and layer positioning             |
| `explanim/authoring`, `explanim/motion` | Components, composition and timeline helpers                            |
| `explanim/presentation`                 | Mounting, presenter view, annotations, video and print                  |
| `explanim/render`                       | Node API for MP4 export, stop timing, preview galleries and handoffs    |
| `explanim/narration`                    | Script `[cue]` parsing, pause alignment, overlap checks and subtitles   |
| `explanim/audit`                        | Node API that lints every stop and the motion between them              |
| `explanim/svg`                          | Ready-made diagrams, number lines, byte grids and graph walks           |
| `explanim/extras`, `explanim/icons`     | Optional icons, point scatter, book spines, bookmarks and paired tracks |
| `explanim/math`                         | MathJax SVG, semantic terms and equation transitions                    |
| `explanim/three`, `explanim/maps`       | Optional Three.js compositor and MapLibre backdrop                      |
| `explanim/vite`, `explanim/relay`       | Vite pairing plugin and server-side relay APIs                          |

See [SKILLS.md](SKILLS.md) for the end-to-end storytelling, animation and narration workflow, [Design and authoring](docs/authoring.md) for motion, layout and cleanup, and [Presentation](docs/presentation.md) for embedding, speaker tools, print and phone control.

## Develop

| Command            | Result                                                          |
| ------------------ | --------------------------------------------------------------- |
| `pnpm test`        | Unit and dependency boundary tests                              |
| `pnpm build:lib`   | ESM, TypeScript declarations and assets in `dist/`              |
| `pnpm build`       | Library, consumer type check and static example in `demo-dist/` |
| `pnpm preview`     | Serve the built example locally                                 |
| `pnpm video`       | Render the example to `media/sine.mp4`                          |
| `pnpm check:audit` | Lint the example, or another deck with `--root <dir>`           |
| `pnpm check`       | Formatting, type checks, unit tests, builds and browser checks  |

For browser checks, set `CHROME_BIN` to a local Chrome executable or run `pnpm exec playwright install chromium` once. The [architecture guide](docs/architecture.md) describes the module boundaries and test coverage.

## Releases

GitHub Actions runs `pnpm check`, packs the library and renders the sine lesson on pull requests and pushes to `main`. Download the `release-assets` artifact to try the package or review the video and subtitles.

To prepare a release, push a tag matching the version in `package.json`, such as `v0.1.0`. After the same checks pass, the workflow creates a draft GitHub release with the package, MP4, SRT and VTT. Review the draft and publish it from GitHub. The workflow leaves npm untouched.

## License

The framework code is licensed under [Apache-2.0](LICENSE). The bundled Jost fonts use the [SIL Open Font License](src/theme/fonts/OFL.txt). Dependencies keep their own licenses, including the [GSAP Standard License](https://gsap.com/standard-license/).
