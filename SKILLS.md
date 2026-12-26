---
name: explanim
description: Author, audit, narrate, and render animated technical explainer decks in Explanim. Use when planning a storyboard, writing scenes or transitions, smoothing steep explanations, aligning voiceover cues, extracting reusable primitives, or checking a deck before commit.
---

# Explanim Authoring Skill

This guide covers the workflow and principles for building animated technical decks in Explanim. Pair it with [docs/authoring.md](docs/authoring.md) for API syntax and [docs/presentation.md](docs/presentation.md) for embedding and video export.

## Quick workflow

Work in this order. Do not start writing SVG before the storyboard reads cleanly without visuals.

1. **Storyboard and script:** Write a `scene/beat` sequence with one question per scene and `[cue]` markers on the words a move waits for.
2. **Cold-reader pass:** Have a fresh reader (or separate subagent) review _only_ the spoken lines plus brief visual notes, without reading your source doc, to catch steep leaps and missing context.
3. **Draw the deck:** Reuse one grid and shared scene helpers so unchanged ink stays locked across handoffs.
4. **Record and align:** Record narration (keeping takes verbatim and evenly paced), measure stops, converge `hold` and `cue` times with `explanim/narration`, and check for zero speech overlaps.
5. **Inspect visually:** Run the strict audit, regenerate stop previews, capture handoffs, and look at both resting stops and mid-beat / mid-transition frames.
6. **Verify and commit:** Run `pnpm check` in a source checkout, remove scratch probe folders, and keep reusable framework commits separate from deck commits.

## 1. Storytelling and smoothing steep learning curves

Technical videos lose viewers in jumps between ideas, not because an individual idea is hard.

- **Open with a familiar hook and close the loop:** Start with a question or everyday scenario the audience already recognizes before introducing the unfamiliar domain. Park that opening question, work through the main problem, and return to the opening scenario at the end so the viewer sees the shared structure.
- **Steer every scene with one question:** End every scene with one unanswered question that the next scene opens by testing. Do not introduce a technique before the audience watches the simpler attempt fail; relax one simplifying assumption per step.
- **Explain why before how:** State the reason behind every constraint, bound, and safeguard before describing the mechanism itself. Viewers should understand _why_ a naive approach is unavailable, _why_ a scope is restricted, and _why_ a check can still miss an edge case before seeing the fix.
- **Move one idea at a time (known-to-new):** Begin each sentence with something the viewer just saw or knows, and introduce at most one new piece at the end.
- **Never skip a visual bridge when changing encodings:** Whenever a diagram switches representation (between axes, dimensions, orientations, or levels of abstraction), add a brief transition or intermediate beat that transforms one view into the other so the viewer recognizes it as the same underlying data.
- **Introduce every new axis and direction explicitly:** When a chart enters for the first time, narrate what each axis represents and mark positive and negative directions directly on the stage. Label every axis after the quantity plotted along it, not the quantity encoded in bar height or color.
- **Keep numbers sparse and purposeful:** Keep only the anchor values central to the story plus small illustrative numbers viewers can track mentally. Cut incidental large counts, version strings, sizes, and internal constants. Avoid speaking two long multi-digit numbers back-to-back in one sentence; keep the reference value visible on screen and refer back to it.
- **Do not overload symbols or labels:** Give distinct concepts distinct names and markers rather than reusing one placeholder glyph or one label across a reference input and a derived output. When switching between datasets or revisions, mark the active one quietly on the chart so changing totals do not look contradictory.
- **Match words strictly to pixels:** Keep quantifiers, scope nouns, and failure claims faithful to what is actually drawn. Do not describe a tie as a majority, a subset as the whole, or a partial match as a total miss.
- **Verify analogies against primary sources:** When referencing an external algorithm, system, or paper, check the original source and state plainly where the analogy ends, especially when two methods share only one stage rather than the full pipeline.
- **Write plain, natural spoken prose:** Keep captions at or under 22 words, active voice, and natural to read aloud. Avoid em dashes, hype adjectives, slogans, meta-announcements, middot separators (`·`), and filler openers.

## 2. Authoring diagrams and animations

- **Share one grid and exported metrics:** Anchor aligned rows and plots to one shared horizontal span helper so nothing drifts sideways between scenes. Use `GUTTER`, `BELOW_AXIS`, `SMALL`, `linesAway`, `s.safe`, and `s.titleBaseline` from `explanim` instead of repeating pixel offsets.
- **Use tones, never opacity, to quiet text:** All dark-stage palette tones (`ink`, `muted`, `faint`) meet small-type contrast on `#000`. Dimming `ink` with opacity hurts readability and breaks contrast checks. Use `halo: true` when a label sits near crossing lines.
- **Prefer straight lines and upright geometry:** Let `s.arrow` stay level or upright when ends align, place labels ink-to-ink with `s.place` or `dot`, and reuse `Plot.step` (with `.slice(from, to)`) so step curves stay exact.
- **Clip or fade sliding marks at track edges:** When dots slide across a track, fade them out as they cross either end of the domain so they never slide onto a row label.
- **Use `s.state` for coupled motion:** Drive every dependent coordinate from one reactive model inside `s.state(initial, render)` so labels, arrows, and bars cannot drift apart during seeking, replay, or frame-by-frame export.
- **Keep handoffs effortless:**
  - _Unchanged ink:_ `holdSteady` keeps identical elements in the same spot lit automatically across neighboring scenes. Build scene B's opening on scene A's closing frame via shared helpers (`createPairedTracks`, shared track domains and `y` coordinates) before adding carries.
  - _Moving elements:_ Pass `carry: 'key'` for boxes/labels (and `labelCarry` on `Track` / `AxisOptions`, `titleCarry` on `Plot`, `carry` on `richLabel` and `mathLabel`).
  - _Morphing paths and graphs:_ Pass `carry: { key, morph: true }`. Monotonic piecewise-linear graphs automatically morph place-by-place via `pairGraphs` so vertical steps stay upright.
  - _Camera zoom:_ Mark one matching rectangle on both sides with `carry: { key, zoom: true }` (at most one per handoff). Mark overlays that belong outside the zoom (such as legends or corner indicators) with `{ fixed: true }` so they stay pinned during the flight.
  - _Sequential prose:_ Headings and captions swap sequentially by default so two are never readable on top of each other.
  - _Quiet closing notes:_ Fade secondary notes (citations or further-reading links) in _after_ the final spoken word finishes, during the ending hold.
- **Choose the right package boundary:**
  - Core shapes, `image`, `track`, `plot` (`bar`, `step`, `band`), `shift`, `strip`, `table`, `code`, `indicate`, `camera`, `region`, `lerpRegion`: `explanim`.
  - TeX formulas and inline math: `explanim/math` (`mathLabel`, `richLabel`, `richCaption`).
  - Optional reusable helpers: `explanim/extras` (`createPairedTracks`, `createBookSpine`, `packSpans`, `createBookmark`, `createPatternBar`, `scatterPoints`, `placeInBox`, `seededRandom`) and `explanim/icons` (`drawIcon`, `ICONS`).
  - Deck-specific illustrations stay in the deck folder. Only move a helper into the library when its inputs can express a second caller without branching on a slide ID.

## 3. Narration timing and export

1. **Author `script.txt`:** One line per stop in `scene/beat = Some [cue]text.` form, keeping cue names typed and short.
2. **Record cleanly:** If using TTS, generate multiple takes per line, trim edge silence, measure pause intervals, run verbatim transcription, and prefer an accurate take near ~2.8 to 3.2 words/s without awkward long gaps.
3. **Converge timing in two passes:** Because animation cues shift `motionSec`, run `measureVideoTiming` (from `explanim/render`) twice:
   - Measure `pass1.json` -> `planNarration` + `formatTimingModule` (from `explanim/narration`) -> format `narration-timing.ts`.
   - Measure `pass2.json` -> `planNarration` + `formatTimingModule` -> format `narration-timing.ts`.
   - Measure `final.json` and assert `findSpeechOverlaps(plan)` is empty.
4. **Account for camera zooms:** Subtract `ZOOM_OVERHEAD` (from `explanim`) from the `hold` of any stop that leads into a `zoom: true` handoff, and confirm speech ends cleanly before the next scene's line begins.
5. **Mix and subtitle:** Normalize clips to a consistent loudness (e.g. `-16 LUFS`), mix any ambient bed with ducking and a limiter, and write speech-locked subtitles with `narrationSubtitles`. Note that `renderVideo` overwrites `.srt` and `.vtt` beside the MP4 when `subtitles` is enabled, so pass `subtitles: false` (or overwrite with your speech-locked tracks right after rendering).

## 4. Verification checklist

Never trust TypeScript or passing unit tests alone for visual work.

```sh
# 1. Rebuild dist/ after any src/ change (or run full pnpm check)
pnpm build:lib

# 2. Strict deck audit (target: 0 errors, 0 warnings)
node scripts/audit.mjs --root <deck> --strict

# 3. Generate stop gallery and inspect every changed stop
node scripts/preview.mjs --root <deck> --out <deck>/previews

# 4. Capture handoffs into a scratch dir and inspect transition frames + decisions
node scripts/handoffs.mjs --root <deck> --out /tmp/handoffs

# 5. Full repo gate before committing
pnpm check
```

In an installed package outside a source checkout, run the `explanim` CLI (`audit`, `preview`, `handoffs`, `render`, `pdf`, `timing`, `init`) or call the corresponding functions directly from `explanim/audit` and `explanim/render`.

Also check:

- **Mid-beat frames:** Spot-check frames _during_ animations with transient elements (temporary overlays, callouts, or sliding marks), since resting-stop previews do not show them.
- **Rendered MP4:** Run `ffprobe` to verify streams, resolution, frame rate, and duration, and extract a grid of frames directly from the encoded MP4 with `ffmpeg`.
- **Handoff log:** Scan `scripts/handoffs.mjs` output for unexpected `unmatched` keys or broken retention notes.
- **No stray artifacts or em dashes:** Remove temporary probe/media directories inside the repo before running `pnpm check`, and confirm zero em dashes outside font files and lockfiles.
- **Human audio check:** Automated transcription verifies word accuracy, not pronunciation or intonation. Always remind reviewers to listen for pacing, proper nouns, and long numbers.
- **Module boundaries:** Whenever you add an entry to `package.json` `exports`, add the matching source mapping to `tsconfig.json` `paths` (checked by `tests/boundaries.test.ts`). Run `pnpm build:lib` before running scripts or checking a consumer deck.
- **Clean git history:** Put generic framework edits (with tests and docs) in a separate commit from deck changes. Never run two Playwright/Vite scripts simultaneously against the same `node_modules/.vite` cache.
