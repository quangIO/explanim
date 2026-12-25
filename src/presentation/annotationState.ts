import { DEFAULT_STAGE_SIZE, type StageSize } from '../core/size.js';

export const annotationColors = { gold: '#ffcf5c', red: '#ff646b', blue: '#8ed1ff' } as const;
export type AnnotationColor = keyof typeof annotationColors;
export type AnnotationMode = 'off' | 'laser' | 'pen';
/** Keep complete snapshots small enough for the cloud relay and phone preview. */
export const ANNOTATION_POINT_LIMIT = 65536;
export interface AnnotationPoint {
  x: number;
  y: number;
}
export interface AnnotationStroke {
  id: number;
  color: AnnotationColor;
  points: AnnotationPoint[];
}
export interface AnnotationState {
  scene: number;
  mode: AnnotationMode;
  color: AnnotationColor;
  help: boolean;
  strokes: AnnotationStroke[];
  pointer: AnnotationPoint | null;
  active: number | null;
  nextId: number;
}
export type AnnotationAction =
  | { type: 'scene'; scene: number }
  | { type: 'tool'; tool: 'laser' | 'pen' }
  | { type: 'off' | 'undo' | 'clear' | 'help' }
  | { type: 'color'; color: AnnotationColor }
  | {
      type: 'pointer';
      scene: number;
      phase: 'down' | 'move' | 'up' | 'leave';
      points: AnnotationPoint[];
    };

const modes = new Set(['off', 'laser', 'pen']);
const phases = new Set(['down', 'move', 'up', 'leave']);
const isColor = (value: unknown): value is AnnotationColor =>
  typeof value === 'string' && Object.hasOwn(annotationColors, value);
const isPoint = (value: unknown, size: StageSize): value is AnnotationPoint => {
  if (!value || typeof value !== 'object') return false;
  const { x, y } = value as AnnotationPoint;
  return (
    Number.isFinite(x) &&
    Number.isFinite(y) &&
    x >= 0 &&
    x <= size.width &&
    y >= 0 &&
    y <= size.height
  );
};

/** Bound and validate the messages exchanged with the presenter window. */
export function isAnnotationAction(
  value: unknown,
  size: StageSize = DEFAULT_STAGE_SIZE,
): value is AnnotationAction {
  if (!value || typeof value !== 'object') return false;
  const action = value as AnnotationAction;
  if (action.type === 'scene') return Number.isInteger(action.scene) && action.scene >= 0;
  if (action.type === 'tool') return action.tool === 'laser' || action.tool === 'pen';
  if (action.type === 'color') return isColor(action.color);
  if (['off', 'undo', 'clear', 'help'].includes(action.type)) return true;
  return (
    action.type === 'pointer' &&
    Number.isInteger(action.scene) &&
    action.scene >= 0 &&
    phases.has(action.phase) &&
    Array.isArray(action.points) &&
    action.points.length <= 64 &&
    action.points.every((point) => isPoint(point, size)) &&
    (action.phase === 'leave' || action.points.length > 0)
  );
}

export function isAnnotationState(
  value: unknown,
  size: StageSize = DEFAULT_STAGE_SIZE,
): value is AnnotationState {
  if (!value || typeof value !== 'object') return false;
  const state = value as AnnotationState;
  return (
    Number.isInteger(state.scene) &&
    state.scene >= -1 &&
    modes.has(state.mode) &&
    isColor(state.color) &&
    typeof state.help === 'boolean' &&
    (state.pointer === null || isPoint(state.pointer, size)) &&
    Number.isInteger(state.nextId) &&
    state.nextId >= 0 &&
    Array.isArray(state.strokes) &&
    state.strokes.length <= 200 &&
    state.strokes.every(
      (stroke) =>
        Number.isInteger(stroke.id) &&
        stroke.id >= 0 &&
        isColor(stroke.color) &&
        Array.isArray(stroke.points) &&
        stroke.points.length > 0 &&
        stroke.points.length <= 4096 &&
        stroke.points.every((point) => isPoint(point, size)),
    ) &&
    state.strokes.reduce((total, stroke) => total + stroke.points.length, 0) <=
      ANNOTATION_POINT_LIMIT &&
    (state.active === null || state.strokes.some((stroke) => stroke.id === state.active))
  );
}

export function initialAnnotations(): AnnotationState {
  return {
    scene: -1,
    mode: 'off',
    color: 'gold',
    help: false,
    strokes: [],
    pointer: null,
    active: null,
    nextId: 0,
  };
}

export function annotationShortcut(
  event: Pick<KeyboardEvent, 'key'>,
  state: AnnotationState,
): AnnotationAction | undefined {
  const key = event.key.toLowerCase();
  if (key === 'p') return { type: 'tool', tool: 'laser' };
  if (key === 'b') return { type: 'tool', tool: 'pen' };
  if (key === '?') return { type: 'help' };
  if (key === 'escape' && (state.mode !== 'off' || state.help)) return { type: 'off' };
  if (state.mode === 'off' && !state.help && !state.strokes.length) return;
  if (key === 'z') return { type: 'undo' };
  if (key === 'c') return { type: 'clear' };
  const color = ({ '1': 'gold', '2': 'red', '3': 'blue' } as const)[key as '1' | '2' | '3'];
  if (color) return { type: 'color', color };
}

/** The audience owns this state. Presenter replicas apply the same ordered
 * actions; only initial/reconnect messages need a complete stroke snapshot. */
export function applyAnnotation(state: AnnotationState, action: AnnotationAction): boolean {
  if (action.type === 'scene') {
    if (state.scene === action.scene) return false;
    state.scene = action.scene;
    state.strokes = [];
    state.pointer = null;
    state.active = null;
  } else if (action.type === 'tool') {
    state.mode = state.mode === action.tool ? 'off' : action.tool;
    state.pointer = null;
    state.active = null;
  } else if (action.type === 'off') {
    state.mode = 'off';
    state.help = false;
    state.pointer = null;
    state.active = null;
  } else if (action.type === 'help') state.help = !state.help;
  else if (action.type === 'color') state.color = action.color;
  else if (action.type === 'clear') {
    state.strokes = [];
    state.active = null;
  } else if (action.type === 'undo') {
    state.strokes.pop();
    state.active = null;
  } else if (action.type === 'pointer') {
    if (action.scene !== state.scene || state.mode === 'off') return false;
    if (action.phase === 'leave') {
      state.pointer = null;
      return true;
    }
    state.pointer = action.points.at(-1)!;
    if (state.mode === 'pen') {
      if (action.phase === 'down') {
        if (state.strokes.length >= 200) state.strokes.shift();
        state.active = state.nextId++;
        state.strokes.push({ id: state.active, color: state.color, points: [action.points[0]] });
      }
      const stroke = state.strokes.find((item) => item.id === state.active);
      if (stroke)
        for (const point of action.points) {
          const previous = stroke.points.at(-1)!;
          if (
            stroke.points.length < 4096 &&
            Math.hypot(point.x - previous.x, point.y - previous.y) >= 0.6
          )
            stroke.points.push(point);
        }
      let points = state.strokes.reduce((total, item) => total + item.points.length, 0);
      while (points > ANNOTATION_POINT_LIMIT && state.strokes.length > 1)
        points -= state.strokes.shift()!.points.length;
    }
    if (action.phase === 'up') state.active = null;
  }
  return true;
}
