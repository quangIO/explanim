import { Readable, Writable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRemoteRelay } from '../src/relay/index.js';
import {
  REMOTE_ACK_MS,
  REMOTE_LEASE_MS,
  type RemoteState,
} from '../src/presentation/remote/protocol.js';
import { initialAnnotations } from '../src/presentation/annotationState.js';

class Response extends Writable {
  statusCode = 0;
  headersSent = false;
  chunks: string[] = [];
  writeHead(status: number) {
    this.statusCode = status;
    this.headersSent = true;
    return this;
  }
  override _write(
    chunk: Buffer,
    _encoding: BufferEncoding,
    callback: (error?: Error | null) => void,
  ) {
    this.chunks.push(chunk.toString());
    callback();
  }
  json() {
    return JSON.parse(this.chunks.join(''));
  }
  events(name: string) {
    return this.chunks
      .join('')
      .split('\n\n')
      .filter((s) => s.startsWith(`event: ${name}\n`))
      .map((s) => JSON.parse(s.split('\ndata: ')[1]));
  }
}
const cleanup: Array<() => void> = [];
afterEach(() => {
  for (const stop of cleanup.splice(0)) stop();
  vi.useRealTimers();
});
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
async function harness() {
  const relay = createRemoteRelay();
  cleanup.push(relay.destroy);
  let id = '',
    host = '',
    control = '';
  const start = (route: string, body: unknown, key = control, input?: Readable) => {
    const req = Object.assign(input ?? Readable.from([JSON.stringify(body)]), {
      method: 'POST',
      url: `/__explanim/remote/${route}?id=${id}`,
      headers: {
        host: 'localhost',
        'content-type': 'application/json',
        authorization: `Bearer ${key}`,
      },
    });
    const res = new Response();
    const done = new Promise<Response>((resolve) => res.once('finish', () => resolve(res)));
    relay.middleware(req as unknown as IncomingMessage, res as unknown as ServerResponse, () => {});
    return { req, res, done };
  };
  const post = async (route: string, body: unknown, key = control) => start(route, body, key).done;
  const session = (await post('session', {})).json();
  ({ id, host, control } = session);
  const events = (key = host) => {
    const req = Object.assign(Readable.from([]), {
      method: 'GET',
      url: `/__explanim/remote/events?id=${id}`,
      headers: { host: 'localhost', authorization: `Bearer ${key}` },
    });
    const res = new Response();
    relay.middleware(req as unknown as IncomingMessage, res as unknown as ServerResponse, () => {});
    return res;
  };
  const audience = events();
  const state: RemoteState = {
    revision: 0,
    scene: 0,
    step: 0,
    title: 'Test',
    notes: '',
    size: { width: 1280, height: 720 },
    catalog: [{ title: 'Test', steps: 2 }],
  };
  await post('state', state, host);
  await post(
    'lease',
    { lease: 'initial', epoch: audience.events('presence').at(-1).controlEpoch },
    host,
  );
  const command = (nonce: string, action = 'next', lease = 'initial') => ({
    nonce,
    lease,
    command: { action },
  });
  return { start, post, events, audience, state, host, control, command };
}
describe('remote relay failure paths', () => {
  it('never advertises a lease from before a controller reload', async () => {
    const h = await harness();
    const oldEpoch = h.audience.events('presence').at(-1).controlEpoch;
    const first = h.events(h.control);
    expect(first.events('lease')).toEqual([]);
    expect((await h.post('lease', { lease: 'late-old', epoch: oldEpoch }, h.host)).statusCode).toBe(
      409,
    );
    const epoch = h.audience.events('presence').at(-1).controlEpoch;
    expect((await h.post('lease', { lease: 'current', epoch }, h.host)).statusCode).toBe(200);
    expect(first.events('lease').at(-1).epoch).toBe(epoch);
    first.destroy();
    await tick();
    const reconnected = h.events(h.control);
    expect(reconnected.events('lease')).toEqual([]);
    expect((await h.post('lease', { lease: 'late-current', epoch }, h.host)).statusCode).toBe(409);
  });
  it('deduplicates execution and rejects a conflicting nonce or receipt', async () => {
    const h = await harness();
    const a = h.start('command', h.command('one'));
    const b = h.start('command', h.command('one'));
    await tick();
    expect(h.audience.events('command')).toHaveLength(1);
    expect((await h.post('command', h.command('one', 'prev'))).statusCode).toBe(409);
    expect((await h.post('ack', { nonce: 'one', accepted: true }, h.host)).statusCode).toBe(200);
    expect((await a.done).json()).toEqual({ nonce: 'one', accepted: true });
    expect((await b.done).json()).toEqual({ nonce: 'one', accepted: true });
    expect((await h.post('ack', { nonce: 'one', accepted: false }, h.host)).statusCode).toBe(409);
    expect((await h.post('command', h.command('one'))).json().accepted).toBe(true);
    expect(h.audience.events('command')).toHaveLength(1);
  });
  it('rejects old state and ink arriving after a newer snapshot', async () => {
    const h = await harness();
    expect((await h.post('state', { ...h.state, revision: 2, step: 1 }, h.host)).statusCode).toBe(
      200,
    );
    expect((await h.post('state', { ...h.state, revision: 1 }, h.host)).statusCode).toBe(409);
    const state = { ...initialAnnotations(), scene: 0 };
    expect((await h.post('ink', { revision: 3, state }, h.host)).statusCode).toBe(200);
    expect(
      (await h.post('ink', { revision: 2, action: { type: 'tool', tool: 'pen' } }, h.host))
        .statusCode,
    ).toBe(409);
    expect(
      (await h.post('ink', { revision: 4, action: { type: 'tool', tool: 'pen' } }, h.host))
        .statusCode,
    ).toBe(200);
    expect((await h.post('ink', { revision: 3, state }, h.host)).statusCode).toBe(409);
    const replica = h.events(h.control);
    expect(replica.events('state')[0].step).toBe(1);
    expect(replica.events('ink')[0].state.mode).toBe('pen');
  });
  it('never reexecutes a timed-out command and accepts a late authoritative receipt', async () => {
    vi.useFakeTimers({
      toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    });
    const h = await harness();
    const first = h.start('command', h.command('lost'));
    await tick();
    await vi.advanceTimersByTimeAsync(REMOTE_ACK_MS + 1);
    expect((await first.done).statusCode).toBe(504);
    expect((await h.post('command', h.command('lost'))).statusCode).toBe(504);
    expect((await h.post('ack', { nonce: 'lost', accepted: true }, h.host)).statusCode).toBe(200);
    expect((await h.post('command', h.command('lost'))).json().accepted).toBe(true);
    expect(h.audience.events('command')).toHaveLength(1);
    expect((await h.post('command', h.command('expired'))).statusCode).toBe(409);
    expect(REMOTE_ACK_MS).toBeGreaterThan(REMOTE_LEASE_MS);
  });
  it('replaces a half-open host and revokes a request whose body arrived late', async () => {
    const h = await harness();
    const pending = h.start('command', h.command('pending'));
    await tick();
    h.events();
    expect((await pending.done).statusCode).toBe(409);
    expect((await h.post('command', h.command('stale'))).statusCode).toBe(409);
    const body = new Readable({ read() {} });
    const delayed = h.start('command', {}, h.control, body);
    expect((await h.post('close', {}, h.host)).statusCode).toBe(200);
    body.push(JSON.stringify(h.command('after-close')));
    body.push(null);
    expect((await delayed.done).statusCode).toBe(403);
  });
});
