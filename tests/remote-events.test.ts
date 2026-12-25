import { afterEach, describe, expect, it, vi } from 'vitest';
import { RemoteEventStream } from '../src/presentation/remote/events.js';

const cleanup: Array<() => void> = [];
afterEach(() => {
  for (const stop of cleanup.splice(0)) stop();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

describe('authenticated remote event stream', () => {
  it('acknowledges connection challenges and explicitly disconnects on close', async () => {
    let stream!: ReadableStreamDefaultController<Uint8Array>;
    const fetcher = vi.fn(async (url: string, _init?: RequestInit) =>
      url.includes('/events?')
        ? new Response(
            new ReadableStream({
              start(controller) {
                stream = controller;
              },
            }),
            { headers: { 'Content-Type': 'text/event-stream' } },
          )
        : Response.json({ ok: true }),
    );
    vi.stubGlobal('fetch', fetcher);
    const events = new RemoteEventStream('session-id', 'private-token');
    cleanup.push(() => events.close());
    await turn();
    stream.enqueue(
      new TextEncoder().encode(
        'event: heartbeat\ndata: {"connection":"connection-1","challenge":"challenge-1"}\n\n',
      ),
    );
    await turn();
    const heartbeat = fetcher.mock.calls.find(([url]) => url.includes('/heartbeat?'));
    expect(heartbeat?.[1]?.body).toBe('{"connection":"connection-1","challenge":"challenge-1"}');
    expect(heartbeat?.[1]?.headers).toEqual(
      expect.objectContaining({ Authorization: 'Bearer private-token' }),
    );
    events.close();
    await turn();
    const disconnect = fetcher.mock.calls.find(([url]) => url.includes('/disconnect?'));
    expect(disconnect?.[1]?.body).toBe('{"connection":"connection-1"}');
    expect(disconnect?.[1]?.keepalive).toBe(true);
  });
  it('sends credentials in a header and parses split SSE frames', async () => {
    let stream!: ReadableStreamDefaultController<Uint8Array>;
    const fetcher = vi.fn(
      async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              stream = controller;
            },
          }),
          { headers: { 'Content-Type': 'text/event-stream' } },
        ),
    );
    vi.stubGlobal('fetch', fetcher);
    const events = new RemoteEventStream('session-id', 'private-token');
    cleanup.push(() => events.close());
    const values: string[] = [];
    events.addEventListener('state', (e) => values.push((e as MessageEvent<string>).data));
    await turn();
    expect(events.readyState).toBe(RemoteEventStream.OPEN);
    expect(fetcher.mock.calls[0]).toEqual([
      '/__explanim/remote/events?id=session-id',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer private-token' }),
        redirect: 'error',
      }),
    ]);
    const send = (s: string) => stream.enqueue(new TextEncoder().encode(s));
    send(': keepalive\r\n\r\nevent: sta');
    send('te\r\ndata: {"scene":');
    send('3}\r\n\r\n');
    await turn();
    expect(values).toEqual(['{"scene":3}']);
  });
  it('does not keep retrying a revoked credential', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const fetcher = vi.fn(async () => new Response('{}', { status: 403 }));
    vi.stubGlobal('fetch', fetcher);
    const events = new RemoteEventStream('session-id', 'private-token');
    cleanup.push(() => events.close());
    const errors = vi.fn();
    events.addEventListener('error', errors);
    await turn();
    await vi.advanceTimersByTimeAsync(30000);
    expect(events.readyState).toBe(RemoteEventStream.CLOSED);
    expect(errors).toHaveBeenCalledOnce();
    expect(fetcher).toHaveBeenCalledOnce();
  });
});
