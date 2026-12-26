import type { Scene, SceneTransitionSpec } from '../core/types.js';
import type { MoveOptions } from '../motion/track.js';
import { createSceneFrame, plainText, type SceneFrameTheme, type SceneText } from './sceneFrame.js';
import { createSlide, type SlideContext, type VideoBeatOptions } from './slide.js';

/** Data-only stops share one composition function. */
export interface StoryStop extends VideoBeatOptions {
  readonly id: string;
  readonly caption?: SceneText;
  readonly notes?: string;
  readonly animate?: never;
  readonly enter?: never;
}

/** Build retained objects in setup. Schedule their movement in animate. */
export type StorySetup = Omit<SlideContext, 'tl' | 'motion'> & {
  readonly motion: Pick<SlideContext['motion'], 'model' | 'path'>;
};
export type StoryMotion = Pick<SlideContext['motion'], 'parallel' | 'reveal' | 'copyText'>;

/** The words around a diagram. The same fields serve `slide` and `scene`. */
export interface SlideText extends VideoBeatOptions {
  chapter?: SceneText;
  /** Names the slide for the presenter, and heads it unless `heading` says otherwise. */
  title: string;
  /** Show something else above the diagram, or `false` for nothing. */
  heading?: SceneText | false;
  caption?: SceneText;
  notes?: string;
  /** Override the automatic continuity handoff when entering this slide. */
  transition?: SceneTransitionSpec;
}
interface Header extends SlideText {
  id: string;
}

/** Slide metadata, and the frame that mounts above the diagram once setup has drawn it.
 * A caption element exists only when the opening or some beat has a caption to show. */
export function frameSlide(
  theme: SceneFrameTheme | undefined,
  id: string,
  { chapter, title, heading = title, caption, notes, hold, subtitles, transition }: SlideText,
  beats: readonly { caption?: SceneText }[],
) {
  const captioned = caption !== undefined || beats.some((beat) => beat.caption !== undefined);
  if (!theme && captioned)
    throw new Error(`Slide ${id} has no frame to show a caption in. Use subtitles.`);
  return {
    id,
    title,
    chapter: chapter !== undefined ? plainText(chapter) : undefined,
    transition,
    notes,
    hold,
    subtitles,
    caption: (_: unknown, ctx: SlideContext): HTMLElement | undefined =>
      theme &&
      ctx.own(
        createSceneFrame({
          mount: ctx.stage.dom,
          theme,
          chapter,
          title: heading || undefined,
          caption: captioned ? (caption ?? '') : undefined,
        }),
      ).caption,
  };
}

export interface StorySlideOptions<Model, Stop extends StoryStop> extends Header {
  draw?: never;
  initial?: never;
  setup: (ctx: StorySetup) => Model | Promise<Model>;
  beats: readonly Stop[];
  animate: (model: Model, stop: Readonly<Stop>, motion: StoryMotion) => void | gsap.core.Animation;
}

type Fields = Record<string, number>;
type Frame<T> = T extends number ? number : Readonly<Record<keyof T, number>>;
/** A patch has to name at least one field from the initial state. */
type Target<T> = T extends number
  ? number
  : { [K in keyof T]-?: Record<K, number> & Partial<Frame<T>> }[keyof T];

interface DiagramBeat<T>
  extends Pick<MoveOptions, 'duration' | 'ease'>,
    VideoBeatOptions,
    Pick<StoryStop, 'caption' | 'notes'> {
  to: Target<T>;
}

/** Infer the shape exclusively from initial, including when the values are literal constants. */
export interface DiagramSlideOptions<T extends number | Fields, Beat extends string = string>
  extends Header {
  setup?: never;
  animate?: never;
  /** The opening number or named numeric fields. */
  initial: T;
  /** Build the SVG once and return its per-frame update function. */
  draw: (svg: SVGSVGElement) => (value: Frame<NoInfer<T>>) => void;
  /** One named target per stop, in presentation order. The opening is already named start. */
  beats: Record<Beat, DiagramBeat<NoInfer<T>>> & {
    start?: never;
    ''?: never;
    [index: number]: never;
  };
}

export interface StorySlide<Beat extends string> extends Scene {
  readonly beatNames: readonly ('start' | Beat)[];
}

/** Named beats in the order they were written. */
export function namedBeats<Beat>(id: string, beats: Record<string, Beat>): [string, Beat][] {
  const entries = Object.entries(beats);
  for (const [name] of entries)
    if (/^(0|[1-9]\d*)$/.test(name))
      throw new Error(`Integer keys change beat order in ${id}. Rename ${name} to step${name}.`);
  return entries;
}

function fields(value: number | Fields): Fields {
  if (typeof value === 'number') return { value };
  if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.keys(value).length)
    throw new Error('A diagram needs a number or at least one named numeric field');
  return { ...value };
}

/** Both forms share the same frame, clock, presenter stops and resource lifetime. */
export function bindSlide(theme: SceneFrameTheme) {
  function slide<T extends number | Fields, Beat extends string>(
    options: DiagramSlideOptions<T, Beat>,
  ): StorySlide<Beat>;
  function slide<Model, const Stop extends StoryStop>(
    options: StorySlideOptions<Model, Stop>,
  ): StorySlide<Stop['id']>;
  function slide<T extends number | Fields, Model, Stop extends StoryStop>(
    options: DiagramSlideOptions<T> | StorySlideOptions<Model, Stop>,
  ): Scene {
    const { id } = options;
    const frame = frameSlide(theme, id, options, Object.values(options.beats));

    if (options.draw) {
      const { initial, draw, beats } = options;
      const scalar = typeof initial === 'number';
      const start = fields(initial);
      function setup({ stage, motion }: SlideContext) {
        const render = draw(stage.svg);
        return motion.model(start, (state) => render((scalar ? state.value : state) as Frame<T>));
      }
      return createSlide<ReturnType<typeof setup>>({
        ...frame,
        setup,
        beats: namedBeats(id, beats).map(([name, beat]) => {
          const { to, caption, notes, hold, subtitles, duration, ease } = beat;
          if (scalar !== (typeof to === 'number'))
            throw new Error(`Beat ${id}/${name} must match the initial value`);
          const target = fields(to);
          return {
            id: name,
            caption,
            notes,
            hold,
            subtitles,
            animate: (_, model) => model.to(target, { duration, ease }),
          };
        }),
      });
    }

    const { setup, animate } = options;
    return createSlide<Model>({
      ...frame,
      setup({ tl: _timeline, motion: { model, path }, ...ctx }) {
        return setup({ ...ctx, motion: { model, path } });
      },
      beats: options.beats.map((item) => {
        const stop = Object.freeze({ ...item });
        return {
          id: stop.id,
          caption: stop.caption,
          notes: stop.notes,
          hold: stop.hold,
          subtitles: stop.subtitles,
          animate({ motion: { parallel, reveal, copyText } }, model) {
            return animate(model, stop, { parallel, reveal, copyText });
          },
        };
      }),
    });
  }
  return slide;
}
