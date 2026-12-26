import { describe, expect, it, vi } from 'vitest';
import {
  createVideoController,
  type VideoDefinition,
  type VideoPlayer,
  type VideoPlayerEvents,
  type VideoPlayerFactory,
} from '../src/presentation/video/controller.js';
import {
  validVideoAction,
  validVideoSource,
  validVideoStart,
  validVideoState,
  videoToggleAction,
  videoURL,
  type VideoState,
} from '../src/presentation/video/state.js';
import { remoteCommandKey, validRemoteCommand } from '../src/presentation/remote/protocol.js';

const definition: VideoDefinition = {
  scene: 'demo-video',
  title: 'Recorded demonstration',
  video: { source: { type: 'youtube', id: 'ExampleID01' }, autoplay: true, muted: true },
};
const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
};
function fixture() {
  const pending: Array<{
    events: VideoPlayerEvents;
    signal: AbortSignal;
    resolve(player: VideoPlayer): void;
    reject(error: Error): void;
  }> = [];
  const factory: VideoPlayerFactory = (_definition, events, signal) =>
    new Promise((resolve, reject) => pending.push({ events, signal, resolve, reject }));
  const changed = vi.fn<(state?: VideoState) => void>();
  const controller = createVideoController(factory, changed);
  const player = () => ({
    play: vi.fn<VideoPlayer['play']>(),
    pause: vi.fn(),
    restart: vi.fn(),
    mute: vi.fn(),
    destroy: vi.fn(),
  });
  return { pending, changed, controller, player };
}

describe('recorded video lifecycle', () => {
  it('mutes before autoplay and retains an active player across duplicate progress events', async () => {
    const { controller, pending, player, changed } = fixture();
    controller.select(definition);
    const first = player();
    pending[0].events.status('ready');
    pending[0].resolve(first);
    await flush();
    expect(first.mute).toHaveBeenCalledWith(true);
    expect(first.mute.mock.invocationCallOrder[0]).toBeLessThan(
      first.play.mock.invocationCallOrder[0],
    );
    expect(first.play).toHaveBeenCalledOnce();
    controller.select(definition);
    expect(pending).toHaveLength(1);
    pending[0].events.status('playing');
    const notifications = changed.mock.calls.length;
    pending[0].events.status('playing');
    pending[0].events.muted(true);
    expect(changed).toHaveBeenCalledTimes(notifications);
    expect(controller.snapshot()?.status).toBe('playing');
  });

  it('honors pause and mute while a player is still loading', async () => {
    const { controller, pending, player } = fixture();
    controller.select(definition);
    controller.dispatch({ type: 'pause' });
    controller.dispatch({ type: 'mute', muted: false });
    const first = player();
    pending[0].resolve(first);
    await flush();
    expect(first.play).not.toHaveBeenCalled();
    expect(first.pause).toHaveBeenCalledOnce();
    expect(first.mute).toHaveBeenCalledWith(false);
    expect(controller.snapshot()).toMatchObject({ status: 'paused', muted: false });
  });

  it('waits for an explicit play when a recording has a manual start', async () => {
    const { controller, pending, player } = fixture();
    controller.select({
      ...definition,
      video: { ...definition.video, autoplay: false, startSeconds: 14 },
    });
    const first = player();
    pending[0].events.status('ready');
    pending[0].resolve(first);
    await flush();
    expect(first.play).not.toHaveBeenCalled();
    expect(first.restart).not.toHaveBeenCalled();
    expect(controller.snapshot()).toMatchObject({ status: 'paused', startSeconds: 14 });
    controller.dispatch({ type: 'play' });
    expect(first.play).toHaveBeenCalledOnce();
  });

  it('destroys late players and ignores callbacks from departed slides', async () => {
    const { controller, pending, player, changed } = fixture();
    controller.select(definition);
    controller.select();
    expect(pending[0].signal.aborted).toBe(true);
    const late = player();
    pending[0].resolve(late);
    pending[0].events.status('playing');
    await flush();
    expect(late.destroy).toHaveBeenCalledOnce();
    expect(late.play).not.toHaveBeenCalled();
    expect(controller.snapshot()).toBeUndefined();
    expect(changed.mock.lastCall).toEqual([undefined]);
    expect(controller.dispatch({ type: 'play' })).toBe(false);
  });

  it('reports blocked autoplay, then accepts an explicit play or restart', async () => {
    const { controller, pending, player } = fixture();
    controller.select(definition);
    const first = player();
    first.play.mockRejectedValueOnce(new DOMException('User gesture required', 'NotAllowedError'));
    pending[0].resolve(first);
    await flush();
    expect(controller.snapshot()?.status).toBe('blocked');
    controller.dispatch({ type: 'restart' });
    expect(first.restart).toHaveBeenCalledOnce();
    expect(first.play).toHaveBeenCalledTimes(2);
    pending[0].events.status('playing');
    controller.destroy();
    expect(first.destroy).toHaveBeenCalledOnce();
    expect(pending[0].signal.aborted).toBe(true);
  });

  it('can retry a failed load without reviving the failed instance', async () => {
    const { controller, pending, player } = fixture();
    controller.select(definition);
    pending[0].reject(new Error('Unavailable'));
    await flush();
    expect(controller.snapshot()?.status).toBe('error');
    controller.dispatch({ type: 'play' });
    expect(pending[0].signal.aborted).toBe(true);
    expect(pending).toHaveLength(2);
    pending[0].events.status('playing');
    expect(controller.snapshot()?.status).toBe('loading');
    const next = player();
    pending[1].resolve(next);
    await flush();
    expect(next.play).toHaveBeenCalledOnce();
  });

  it('still retries a failed load after an intervening pause', async () => {
    for (const resumeAction of ['play', 'restart'] as const) {
      const { controller, pending, player } = fixture();
      controller.select(definition);
      pending[0].reject(new Error('Unavailable'));
      await flush();
      expect(controller.snapshot()?.status).toBe('error');
      controller.dispatch({ type: 'pause' });
      controller.dispatch({ type: resumeAction });
      expect(pending).toHaveLength(2);
      const next = player();
      pending[1].resolve(next);
      await flush();
      expect(next.play).toHaveBeenCalledOnce();
    }
  });
});

describe('recorded video protocol', () => {
  it('validates cue positions and preserves them in direct video links', () => {
    expect(validVideoStart(0)).toBe(true);
    expect(validVideoStart(14)).toBe(true);
    for (const value of [-1, 1.5, Infinity, NaN, '14', Number.MAX_SAFE_INTEGER + 1])
      expect(validVideoStart(value)).toBe(false);
    expect(videoURL(definition.video.source)).toBe('https://www.youtube.com/watch?v=ExampleID01');
    expect(videoURL(definition.video.source, 14)).toBe(
      'https://www.youtube.com/watch?v=ExampleID01&t=14s',
    );
    expect(videoURL({ type: 'file', src: '/demo.mp4?version=2#t=1' }, 14)).toBe(
      '/demo.mp4?version=2#t=14',
    );
  });

  it('accepts only explicit playback commands and bounded safe sources', () => {
    expect(validVideoSource(definition.video.source)).toBe(true);
    expect(validVideoSource({ type: 'youtube', id: 'bad?id' })).toBe(false);
    expect(validVideoSource({ type: 'file', src: '/recording.mp4' })).toBe(true);
    expect(validVideoSource({ type: 'file', src: 'javascript:alert(1)' })).toBe(false);
    expect(validVideoSource({ type: 'file', src: 'https://user:password@example.com/a' })).toBe(
      false,
    );
    expect(validVideoAction({ type: 'toggle' })).toBe(false);
    expect(validVideoAction({ type: 'mute', muted: 'yes' })).toBe(false);
    const command = { action: 'video', scene: 22, input: { type: 'play' } } as const;
    expect(validRemoteCommand(command)).toBe(true);
    expect(
      validRemoteCommand({ action: 'demo', scene: 22, input: { type: 'show', visible: true } }),
    ).toBe(false);
    expect(validRemoteCommand({ ...command, scene: -1 })).toBe(false);
    expect(remoteCommandKey(command)).toBe(
      remoteCommandKey({ input: command.input, scene: 22, action: 'video' }),
    );
    expect(remoteCommandKey(command)).not.toBe(
      remoteCommandKey({ ...command, input: { type: 'pause' } }),
    );
  });

  it('shares status without sharing media or accepting untrusted player state', () => {
    const state: VideoState = {
      scene: definition.scene,
      title: definition.title,
      source: definition.video.source,
      status: 'playing',
      muted: true,
    };
    expect(validVideoState(state)).toBe(true);
    expect(validVideoState({ ...state, startSeconds: 14 })).toBe(true);
    expect(validVideoState({ ...state, startSeconds: -1 })).toBe(false);
    expect(validVideoState({ ...state, status: 'capturing' })).toBe(false);
    expect(videoToggleAction(state)).toEqual({ type: 'pause' });
    expect(videoToggleAction({ ...state, status: 'paused' })).toEqual({ type: 'play' });
    expect(videoToggleAction({ ...state, status: 'ended' })).toEqual({ type: 'restart' });
  });
});
