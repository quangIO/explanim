/** Logical drawing coordinates, independent of CSS pixels and device scale. */
export interface StageSize {
  readonly width: number;
  readonly height: number;
}

export const DEFAULT_STAGE_SIZE: StageSize = Object.freeze({ width: 1280, height: 720 });

/** Common logical stage sizes: 16:9 widescreen, 9:16 vertical, and 1:1 square. */
export const STAGE_PRESETS = Object.freeze({
  landscape: DEFAULT_STAGE_SIZE,
  portrait: Object.freeze({ width: 720, height: 1280 }),
  square: Object.freeze({ width: 1080, height: 1080 }),
}) satisfies Record<'landscape' | 'portrait' | 'square', StageSize>;

export function resolveStageSize(size: Partial<StageSize> = {}): StageSize {
  const result = { ...DEFAULT_STAGE_SIZE, ...size };
  if (![result.width, result.height].every((n) => Number.isSafeInteger(n) && n > 0))
    throw new Error('Stage dimensions must be positive integers');
  return Object.freeze(result);
}

/** Capture only properties installed by the stage, leaving host styles intact. */
export function setStageSize(element: HTMLElement, size: StageSize): () => void {
  const props = ['--stage-width', '--stage-height', '--stage-aspect'];
  const previous = props.map((key) => [
    key,
    element.style.getPropertyValue(key),
    element.style.getPropertyPriority(key),
  ]);
  element.style.setProperty('--stage-width', `${size.width}px`);
  element.style.setProperty('--stage-height', `${size.height}px`);
  element.style.setProperty('--stage-aspect', `${size.width} / ${size.height}`);
  return () => {
    for (const [key, value, priority] of previous) element.style.setProperty(key, value, priority);
  };
}
