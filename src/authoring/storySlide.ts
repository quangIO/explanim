import type { Scene } from '../core/types.js';
import type { MoveOptions } from '../motion/track.js';
import { createSceneFrame, type SceneFrameTheme, type SceneText } from './sceneFrame.js';
import { createSlide, type SlideContext, type VideoBeatOptions } from './slide.js';

/** Data-only stops share one composition function. */
export interface StoryStop extends VideoBeatOptions {
  readonly id: string;
  readonly caption?: string;
  readonly notes?: string;
  readonly animate?: never;
  readonly enter?: never;
}

/** Build retained objects in setup. Schedule their movement in animate. */
export type StorySetup = Omit<SlideContext, 'tl' | 'motion'> & {
  readonly motion: Pick<SlideContext['motion'], 'model' | 'path'>;
};
export type StoryMotion = Pick<SlideContext['motion'], 'parallel' | 'reveal' | 'copyText'>;

interface Header extends VideoBeatOptions {
  id: string;
  chapter: SceneText;
  title: string;
  caption: SceneText;
  notes?: string;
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
    const { id, chapter, title, caption, notes } = options;
    const frame = {
      id,
      title,
      notes,
      hold: options.hold,
      subtitles: options.subtitles,
      caption: (_: unknown, ctx: SlideContext) =>
        ctx.own(createSceneFrame({ mount: ctx.stage.dom, theme, chapter, title, caption })).caption,
    };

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
        beats: Object.entries(beats).map(([name, beat]) => {
          const { to, caption, notes, hold, subtitles, duration, ease } = beat;
          // Integer keys would silently move ahead of earlier beats in Object.entries.
          if (/^(0|[1-9]\d*)$/.test(name))
            throw new Error(
              `Integer keys change beat order in ${id}. Rename ${name} to step${name}.`,
            );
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
