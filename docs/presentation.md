# Presentation

Use `await present(slide)` or `await present([intro, example, summary])` for the default `#app` host. In a Vite entry module, pass `{ hot: import.meta.hot }` as the second argument to release the deck on module replacement. For a different host use `mountPresentation(app, scenes)`. Both functions route speaker, export and remote windows before creating the audience deck. Those auxiliary windows return `null`. The [example host](../example/index.html) supplies the full-page container and the stage.

| Action                                      | Keys                                    |
| ------------------------------------------- | --------------------------------------- |
| Next or previous beat                       | Right or Left, Space to advance         |
| Next or previous slide                      | Down or Up, or Shift with Right or Left |
| First or last slide                         | G twice in lowercase, or Shift+G        |
| Speaker view with current and next previews | S                                       |
| Find a slide in speaker view                | /                                       |
| Black out or restore the audience screen    | .                                       |
| Fullscreen                                  | F                                       |
| Pointer, pen, exit tool                     | P, B, Esc                               |
| Ink color, undo, clear                      | 1–3, Z, C                               |
| Print or save a PDF                         | E                                       |
| Play or pause a video, restart              | D, Shift+D                              |
| Pair a remote, end pairing                  | R, Shift+R                              |
| Shortcut guide                              | ?                                       |

Use the segment buttons to jump within the current slide. The circular arrow replays the current beat. Shift-click a navigation arrow to change slides. Numeric URLs are zero-based. `#s0.2` opens the third stop of the first slide.

Speaker notes in the scene definition are available to the presenter and paired remote. Private notes typed into speaker view stay in browser storage. The presenter can jump away and use **Return to talk** to resume.

For PDF export choose completed slides or every beat, prepare the pages, then use the browser print dialog. Pages capture the SVG and HTML layers. Supply a poster or `printTitle` for media and canvas-only scenes.

## Embed in a page

Supply a positioned host with an explicit size. Slides made with `story.slide` or `createSlide` can be shared across hosts. Each deck gets its own playback state. For embedded decks, turn off shared keyboard, progress and URL handling.

```ts
import { mountDeck } from 'explanim';

const session = mountDeck(host, scenes, {
  navigation: false,
  buttons: false,
  tools: false,
  syncHash: false,
  globalProgress: false,
});
await session.ready;
await session.deck.goTo('sine', 'peak');
```

Call `session.destroy()` when the page removes the deck. Use `deck.onProgress(listener)` for a custom toolbar. The returned function unsubscribes. Await `deck.whenSettled()` when an assertion needs the final rendered state.

## Pair a phone

The example's Vite configuration runs an in-memory relay during development and preview. A static deployment needs a server for pairing. Local navigation, presenter and print work without the relay.

To add the relay to a Vite app, import `remoteControlPlugin` from `explanim/vite` and add `remoteControlPlugin()` to `plugins`. Open the presentation at an address the phone can reach. Press **R** and scan the QR code. The link grants control of this session, so keep it private. **Shift+R** ends the session. The default development server listens locally.

The remote provides speaker notes, a slide picker, playback controls and drawing tools. The audience window owns the presentation state. The relay sends changes at presenter stops, and a local navigation action takes precedence over a pending phone command.

## Export an MP4

Keep the same browser entry that calls `present` or `mountPresentation`. The [render script](../example/render.mjs) runs in Node and captures a dedicated full-window stage with the presentation controls hidden. It starts the project's Vite server on loopback and closes it after encoding. A running presentation can also be supplied by URL.

The source checkout includes Playwright and Vite as development dependencies. In another project, add Playwright with `pnpm add -D playwright` and use Vite for automatic startup. Provide Chromium with `pnpm exec playwright install chromium` or use an installed Google Chrome. The encoder needs FFmpeg with `libx264`. Set `CHROME_BIN` or `FFMPEG_BIN` to select a specific executable.

```js
import { renderVideo } from 'explanim/render';

const video = await renderVideo({
  output: 'media/preview.mp4',
  scene: 'sine',
  width: 1280,
  fps: 30,
});
console.log(video.output, video.frames, video.duration);
```

| Option        | Default               | Meaning                                                                                                                   |
| ------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `output`      | Required              | MP4 path relative to the working directory. A successful render replaces the file.                                        |
| `scene`       | Whole deck            | Render just this slide ID.                                                                                                |
| `url`         | Local Vite project    | Use an already served presentation, for example `http://127.0.0.1:5173/`.                                                 |
| `root`        | Working directory     | Vite project to start when there is no `url`.                                                                             |
| `width`       | Stage width           | Scale the output while preserving the stage aspect ratio. Both dimensions must be even integers.                          |
| `quality`     | `'final'`             | `'preview'` captures JPEG at 24 fps and encodes with the fastest preset.                                                  |
| `fps`         | `60` or `24`          | Integer frame rate from 1 to 240. The default follows `quality`.                                                          |
| `hold`        | Reading time          | Set a fixed pause in seconds for stops without their own hold.                                                            |
| `transitions` | `true`                | Set to `false` to cut directly between slides.                                                                            |
| `subtitles`   | `true`                | Embed a selectable track and write SRT and VTT files. Use `'files'` for separate files only or `false` to skip subtitles. |
| `audio`       | None                  | Add this soundtrack, padded or cut to the length of the video.                                                            |
| `concurrency` | Up to 4 (multi-scene) | Separate headless Chrome processes used to render multi-scene decks in parallel (concatenated without re-encoding).       |
| `onProgress`  | None                  | Receive the number of frames captured so far.                                                                             |

Omit `hold` to let each stop follow the text. A slide's `hold` fixes its opening pause. A beat's `hold` fixes the pause after that beat. Both take precedence over the render option. Use `hold: 0` to continue immediately. With `withPresenterStops`, only the selected stops pause. Moves and explicit pauses round to the nearest frame. The result includes `output`, `width`, `height`, `fps`, `frames` and `duration` in seconds, and the `stops` with their start, motion and end.

To narrate a deck, call `measureVideoTiming` with the same timing options. It returns the same `stops` without capturing a frame. Record to those intervals, set each `hold` to fit, then pass the recording as `audio`.

Drive animation through the scene timeline so the exporter controls its clock. Timers, live feeds, CSS animations and independent render loops can vary between frames. The exporter rejects embedded video slides. For custom scenes, complete asynchronous setup before returning and label each presenter stop.

### Subtitles

Set `subtitles` on the slide for the opening or on an individual beat. The setting applies to that interval only. It leaves the slide's visible caption and presenter notes unchanged.

| Value on a slide or beat                       | What viewers see in the subtitle track                                                                |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Omitted                                        | The current caption, including a caption retained from an earlier beat. Presenter notes stay private. |
| `'Follow the dot.'`                            | One cue for the whole interval.                                                                       |
| `['Follow the dot.', 'Now check its height.']` | Two successive cues. The second gets more time.                                                       |
| `false`                                        | No subtitles during this interval.                                                                    |

The first cue starts with the move. The renderer estimates reading time at three words per second and at 16 characters per second. It uses the longer estimate so that long identifiers and expressions get enough time. Each cue gets another 0.6 seconds to let the viewer take in the new text.

The opening gets the full reading time. Later stops count time already spent reading during the move and keep the finished diagram visible for at least 0.8 seconds. Stops without cues keep the final image on screen for two seconds. Disabling subtitle output in `renderVideo` keeps the same pacing.

The [sine example](../example/main.ts) gives the trough two cues. At 60 fps the first lasts about 2.67 seconds and the second about 2.27 seconds. Set a fixed `hold` and the cues divide the available time in the same proportions. Changing an earlier beat shifts both cues automatically.

Use a newline inside a string for two lines displayed together. An empty string in an array reserves a silent gap weighted as one second. Cue boundaries snap to video frames. An interval with zero frames produces no cues. If there are more cues than available frames, increase the hold. Grouping presenter stops preserves subtitle changes inside the group. Handoffs between slides are subtitle-free.

`renderVideo` writes the files beside the MP4 with the same base name and returns their paths as `video.subtitles.srt` and `video.subtitles.vtt`. Existing files at those paths are replaced. If subtitles are disabled or the render contains no cues, `video.subtitles` is `null` and the renderer leaves existing text files alone. Players may enable the embedded track automatically. Choose `subtitles: 'files'` in the render options to keep the MP4 video-only.

## Add a video

`createVideoSlide` accepts a file source such as `{ type: 'file', src: '/clip.mp4' }` or a YouTube source with an `id`. Pass a title, unique slide ID and optional `poster`, `startSeconds`, `autoplay` and `muted`. The audience owns playback. Other windows send controls and show the poster.
