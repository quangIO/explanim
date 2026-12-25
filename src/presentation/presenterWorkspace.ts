import type { Scene } from '../core/types.js';

export interface PresenterClock {
  elapsed: number;
  startedAt: number | null;
  budget: number;
}
export interface PresenterReturn {
  sceneId: string;
  step: number;
}
export const clockElapsed = (clock: PresenterClock, now = Date.now()) =>
  clock.elapsed + (clock.startedAt === null ? 0 : Math.max(0, now - clock.startedAt));
export const clockText = (ms: number) => {
  const seconds = Math.floor(Math.abs(ms) / 1000);
  return `${ms < 0 ? '−' : ''}${Math.floor(seconds / 60)
    .toString()
    .padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`;
};

/** Presenter-only metadata. Stable scene IDs survive slide reordering. */
export function createPresenterWorkspace(
  key: string,
  scenes: readonly Pick<Scene, 'id' | 'steps'>[],
  storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage,
) {
  const ids = new Map(scenes.map((scene) => [scene.id, scene.steps]));
  const notes = new Map<string, string>();
  let clock: PresenterClock = { elapsed: 0, startedAt: null, budget: 0 };
  let returnTo: PresenterReturn | null = null;
  const validReturn = (value: unknown): value is PresenterReturn => {
    if (!value || typeof value !== 'object') return false;
    const v = value as PresenterReturn;
    return (
      ids.has(v.sceneId) && Number.isInteger(v.step) && v.step >= 0 && v.step < ids.get(v.sceneId)!
    );
  };
  try {
    const value = JSON.parse(storage.getItem(key) ?? 'null');
    if (value?.notes && typeof value.notes === 'object')
      for (const [id, note] of Object.entries(value.notes))
        if (ids.has(id) && typeof note === 'string') notes.set(id, note.slice(0, 20000));
    const c = value?.clock;
    if (
      c &&
      Number.isFinite(c.elapsed) &&
      c.elapsed >= 0 &&
      (c.startedAt === null || Number.isFinite(c.startedAt)) &&
      Number.isFinite(c.budget) &&
      c.budget >= 0 &&
      c.budget <= 480
    )
      clock = { elapsed: c.elapsed, startedAt: c.startedAt, budget: c.budget };
    if (validReturn(value?.returnTo)) returnTo = { ...value.returnTo };
  } catch {
    /* Storage is optional. */
  }
  const save = () => {
    try {
      storage.setItem(key, JSON.stringify({ notes: Object.fromEntries(notes), clock, returnTo }));
    } catch {
      /* Storage is optional. */
    }
  };
  return {
    note: (id: string) => notes.get(id) ?? '',
    setNote(id: string, text: string) {
      if (!ids.has(id)) return;
      if (text) notes.set(id, text.slice(0, 20000));
      else notes.delete(id);
      save();
    },
    clock: () => ({ ...clock }),
    toggleClock(now = Date.now()) {
      clock = {
        ...clock,
        elapsed: clockElapsed(clock, now),
        startedAt: clock.startedAt === null ? now : null,
      };
      save();
    },
    resetClock(now = Date.now()) {
      clock = { ...clock, elapsed: 0, startedAt: clock.startedAt === null ? null : now };
      save();
    },
    setBudget(minutes: number) {
      if (Number.isFinite(minutes) && minutes >= 0 && minutes <= 480) {
        clock.budget = minutes;
        save();
      }
    },
    returnTo: () => (returnTo ? { ...returnTo } : null),
    remember(position: PresenterReturn) {
      if (!returnTo && validReturn(position)) {
        returnTo = { ...position };
        save();
      }
    },
    clearReturn() {
      returnTo = null;
      save();
    },
  };
}
