import { describe, expect, it, vi } from 'vitest';
import { createRemoteCommandQueue } from '../src/presentation/remote/transport.js';
import { REMOTE_QUEUE_LIMIT, REMOTE_QUEUE_MS } from '../src/presentation/remote/protocol.js';

function harness() {
  let time = 0;
  const calls: { nonce: string; lease: string; done(value: boolean): void }[] = [];
  const failed = vi.fn();
  const queue = createRemoteCommandQueue({
    now: () => time,
    failed,
    send: (_command, nonce, lease, signal) =>
      new Promise<boolean>((resolve, reject) => {
        calls.push({ nonce, lease, done: resolve });
        signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true });
      }),
  });
  return {
    queue,
    calls,
    failed,
    advance: (ms: number) => {
      time += ms;
    },
  };
}
describe('remote command delivery', () => {
  it('preserves order and the lease captured at the original gesture', async () => {
    const h = harness();
    const first = h.queue.push({ action: 'next' }, 'first', 'lease-one');
    const second = h.queue.push({ action: 'prev' }, 'second', 'lease-two');
    expect(h.calls.map((c) => c.nonce)).toEqual(['first']);
    h.calls[0].done(true);
    expect(await first).toBe(true);
    expect(h.calls.map((c) => [c.nonce, c.lease])).toEqual([
      ['first', 'lease-one'],
      ['second', 'lease-two'],
    ]);
    h.calls[1].done(true);
    expect(await second).toBe(true);
  });
  it('does not replay a command after an uncertain result', async () => {
    const h = harness();
    const first = h.queue.push({ action: 'next' }, 'first', 'old');
    const second = h.queue.push({ action: 'next' }, 'second', 'old');
    h.calls[0].done(false);
    expect(await Promise.all([first, second])).toEqual([false, false]);
    expect(h.calls).toHaveLength(1);
    expect(h.failed).toHaveBeenCalledOnce();
    const fresh = h.queue.push({ action: 'prev' }, 'fresh', 'new');
    h.calls[1].done(true);
    expect(await fresh).toBe(true);
  });
  it('expires queued gestures rather than delivering them late', async () => {
    const h = harness();
    const first = h.queue.push({ action: 'next' }, 'first', 'old');
    const delayed = h.queue.push({ action: 'next' }, 'late', 'old');
    h.advance(REMOTE_QUEUE_MS + 1);
    h.calls[0].done(true);
    expect(await Promise.all([first, delayed])).toEqual([true, false]);
    expect(h.calls).toHaveLength(1);
    expect(h.failed).toHaveBeenCalledOnce();
  });
  it('bounds the backlog and cancels an in-flight request on takeover', async () => {
    const h = harness();
    const results = [h.queue.push({ action: 'next' }, 'active', 'old')];
    for (let i = 0; i <= REMOTE_QUEUE_LIMIT; i++)
      results.push(h.queue.push({ action: 'next' }, `queued-${i}`, 'old'));
    expect((await Promise.all(results)).every((v) => !v)).toBe(true);
    expect(h.calls).toHaveLength(1);
    expect(h.failed).toHaveBeenCalledOnce();
  });
});
