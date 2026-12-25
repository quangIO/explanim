import { describe, expect, it } from 'vitest';
import {
  annotationShortcut,
  applyAnnotation,
  initialAnnotations,
  isAnnotationAction,
  isAnnotationState,
  ANNOTATION_POINT_LIMIT,
} from '../src/presentation/annotationState.js';

describe('presentation annotations', () => {
  it('drops the oldest complete stroke when a snapshot reaches its point budget', () => {
    const state = initialAnnotations();
    state.scene = 0;
    state.mode = 'pen';
    state.strokes = Array.from({ length: 17 }, (_, id) => ({
      id,
      color: 'gold' as const,
      points: Array.from({ length: id < 15 ? 4096 : 2048 }, () => ({ x: 1, y: 1 })),
    }));
    state.active = 16;
    state.nextId = 17;
    expect(state.strokes.reduce((n, stroke) => n + stroke.points.length, 0)).toBe(
      ANNOTATION_POINT_LIMIT,
    );
    expect(isAnnotationState(state)).toBe(true);
    applyAnnotation(state, {
      type: 'pointer',
      scene: 0,
      phase: 'move',
      points: [{ x: 100, y: 200 }],
    });
    expect(state.strokes[0].id).toBe(1);
    expect(state.strokes.at(-1)?.points.at(-1)).toEqual({ x: 100, y: 200 });
    expect(isAnnotationState(state)).toBe(true);
  });
  it('retains ink across beats and rejects a delayed pointer after changing slides', () => {
    const state = initialAnnotations();
    applyAnnotation(state, { type: 'scene', scene: 4 });
    applyAnnotation(state, { type: 'tool', tool: 'pen' });
    applyAnnotation(state, {
      type: 'pointer',
      scene: 4,
      phase: 'down',
      points: [{ x: 10, y: 20 }],
    });
    applyAnnotation(state, {
      type: 'pointer',
      scene: 4,
      phase: 'move',
      points: [{ x: 80, y: 40 }],
    });
    expect(applyAnnotation(state, { type: 'scene', scene: 4 })).toBe(false);
    expect(state.strokes[0].points).toHaveLength(2);
    expect(isAnnotationState(structuredClone(state))).toBe(true);
    applyAnnotation(state, { type: 'scene', scene: 5 });
    expect(
      applyAnnotation(state, {
        type: 'pointer',
        scene: 4,
        phase: 'move',
        points: [{ x: 90, y: 50 }],
      }),
    ).toBe(false);
    expect(state.strokes).toEqual([]);
    expect(state.active).toBe(null);
    expect(state.mode).toBe('pen');
  });
  it('ends an active stroke when undoing, clearing, or leaving drawing mode', () => {
    for (const action of ['undo', 'clear', 'off'] as const) {
      const state = initialAnnotations();
      applyAnnotation(state, { type: 'scene', scene: 0 });
      applyAnnotation(state, { type: 'tool', tool: 'pen' });
      applyAnnotation(state, {
        type: 'pointer',
        scene: 0,
        phase: 'down',
        points: [{ x: 10, y: 20 }],
      });
      applyAnnotation(state, { type: action });
      applyAnnotation(state, {
        type: 'pointer',
        scene: 0,
        phase: 'move',
        points: [{ x: 90, y: 50 }],
      });
      expect(state.active).toBe(null);
      expect(state.strokes.flatMap((stroke) => stroke.points)).not.toContainEqual({ x: 90, y: 50 });
    }
  });
  it('bounds cross-window messages and leaves unrelated shortcuts alone', () => {
    expect(
      isAnnotationAction({
        type: 'pointer',
        scene: 0,
        phase: 'down',
        points: [{ x: Infinity, y: 1 }],
      }),
    ).toBe(false);
    expect(
      isAnnotationAction({
        type: 'pointer',
        scene: 0,
        phase: 'down',
        points: Array(65).fill({ x: 1, y: 1 }),
      }),
    ).toBe(false);
    const state = initialAnnotations();
    expect(annotationShortcut({ key: 'c' }, state)).toBeUndefined();
    expect(annotationShortcut({ key: 'Escape' }, state)).toBeUndefined();
    expect(annotationShortcut({ key: 'P' }, state)).toEqual({ type: 'tool', tool: 'laser' });
  });
});
