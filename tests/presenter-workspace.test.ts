import { describe, expect, it } from 'vitest';
import {
  createPresenterWorkspace,
  clockElapsed,
  clockText,
} from '../src/presentation/presenterWorkspace.js';
import { remoteCommandKey, validRemoteCommand } from '../src/presentation/remote/protocol.js';

describe('presenter workspace', () => {
  const scenes = [
    { id: 'one', steps: 4 },
    { id: 'two', steps: 2 },
  ];
  const store = () => {
    const map = new Map<string, string>();
    return {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, value);
      },
    };
  };
  it('keeps private notes and the original detour point across reordering and reopen', () => {
    const storage = store(),
      first = createPresenterWorkspace('test', scenes, storage);
    first.setNote('one', 'Remember the demo');
    first.remember({ sceneId: 'one', step: 2 });
    first.remember({ sceneId: 'two', step: 0 });
    const second = createPresenterWorkspace('test', [scenes[1], scenes[0]], storage);
    expect(second.note('one')).toBe('Remember the demo');
    expect(second.returnTo()).toEqual({ sceneId: 'one', step: 2 });
    second.clearReturn();
    expect(createPresenterWorkspace('test', scenes, storage).returnTo()).toBeNull();
  });
  it('preserves a running clock without timer writes and pauses exactly', () => {
    const storage = store(),
      first = createPresenterWorkspace('test', scenes, storage);
    first.setBudget(45);
    first.toggleClock(1000);
    const second = createPresenterWorkspace('test', scenes, storage);
    expect(clockElapsed(second.clock(), 61000)).toBe(60000);
    second.toggleClock(61000);
    expect(clockElapsed(second.clock(), 120000)).toBe(60000);
    second.resetClock();
    expect(second.clock()).toEqual({ elapsed: 0, startedAt: null, budget: 45 });
    expect(clockText(-61000)).toBe('−01:01');
  });
  it('uses explicit idempotent blackout commands', () => {
    expect(validRemoteCommand({ action: 'curtain', visible: true })).toBe(true);
    expect(validRemoteCommand({ action: 'curtain', visible: 'toggle' })).toBe(false);
    expect(remoteCommandKey({ action: 'curtain', visible: true })).not.toBe(
      remoteCommandKey({ action: 'curtain', visible: false }),
    );
  });
});
