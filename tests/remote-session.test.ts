import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryRemoteJournal, RemoteSession, type RelayPeer } from '../src/relay/session.js';
import { remoteHash } from '../src/relay/security.js';
import { remoteEventResponse, readRemoteJson, RemoteRequestError } from '../src/relay/http.js';
import { initialAnnotations } from '../src/presentation/annotationState.js';
import type { RemoteState } from '../src/presentation/remote/protocol.js';
import { REMOTE_CONNECTION_TIMEOUT_MS } from '../src/presentation/remote/protocol.js';

const state: RemoteState = {
  revision: 0,
  scene: 0,
  step: 0,
  title: 'Test',
  notes: '',
  size: { width: 1280, height: 720 },
  catalog: [{ title: 'Test', steps: 2 }],
};
const cleanup: Array<() => void> = [];
afterEach(() => {
  for (const stop of cleanup.splice(0)) stop();
  vi.useRealTimers();
});
function peer(role: RelayPeer['role'] = 'host') {
  const frames: string[] = [];
  return {
    role,
    frames,
    send: (frame: Uint8Array) => {
      frames.push(new TextDecoder().decode(frame));
    },
    close: vi.fn(),
    events: (name: string) =>
      frames
        .filter((f) => f.startsWith(`event: ${name}\n`))
        .map((f) => JSON.parse(f.split('\ndata: ')[1])),
  };
}
describe('shared remote session journal', () => {
  it('binds one-use heartbeat challenges to their role and expires a silent peer', async () => {
    vi.useFakeTimers({
      toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    });
    const session = new RemoteSession(createMemoryRemoteJournal());
    cleanup.push(() => session.close());
    const host = peer();
    const record = host.send;
    host.send = (frame) => {
      record(frame);
      const text = new TextDecoder().decode(frame);
      if (text.startsWith('event: heartbeat\n'))
        void session.request('host', 'heartbeat', JSON.parse(text.split('\ndata: ')[1]));
    };
    session.connect(host);
    const phone = peer('control');
    session.connect(phone);
    const challenge = phone.events('heartbeat')[0];
    expect((await session.request('host', 'heartbeat', challenge)).status).toBe(409);
    expect((await session.request('control', 'heartbeat', challenge)).status).toBe(200);
    expect((await session.request('control', 'heartbeat', challenge)).status).toBe(409);
    await vi.advanceTimersByTimeAsync(REMOTE_CONNECTION_TIMEOUT_MS + 1);
    expect(session.peerCount).toBe(1);
    expect(phone.close).toHaveBeenCalledOnce();
    expect(host.events('presence').at(-1).controllers).toBe(0);
    expect(
      (await session.request('control', 'heartbeat', phone.events('heartbeat').at(-1))).status,
    ).toBe(409);
  });
  it('fails closed after a restart and keeps settled receipts', async () => {
    const journal = createMemoryRemoteJournal();
    journal.advanceEpoch();
    journal.saveCommand('settled', {
      created: Date.now(),
      fingerprint: remoteHash('next'),
      annotation: false,
      result: { status: 200, body: { nonce: 'settled', accepted: true } },
    });
    journal.saveCommand('uncertain', {
      created: Date.now(),
      fingerprint: remoteHash('next'),
      annotation: false,
    });
    const session = new RemoteSession(journal);
    cleanup.push(() => session.close());
    const host = peer();
    session.connect(host);
    expect(journal.epoch()).toBe(2);
    await session.request('host', 'state', { ...state });
    const command = (nonce: string) => ({
      nonce,
      lease: 'before-restart',
      command: { action: 'next' },
    });
    expect((await session.request('control', 'command', command('fresh'))).status).toBe(409);
    expect((await session.request('control', 'command', command('settled'))).body).toEqual({
      nonce: 'settled',
      accepted: true,
    });
    expect((await session.request('control', 'command', command('uncertain'))).status).toBe(409);
    expect(host.events('command')).toEqual([]);
    expect(
      (await session.request('host', 'ack', { nonce: 'uncertain', accepted: true })).status,
    ).toBe(200);
    expect((await session.request('control', 'command', command('uncertain'))).body).toEqual({
      nonce: 'uncertain',
      accepted: true,
    });
    expect(
      (await session.request('host', 'ack', { nonce: 'uncertain', accepted: false })).status,
    ).toBe(409);
  });

  it('streams a large shared ink frame to multiple peers without detaching it', async () => {
    const session = new RemoteSession(createMemoryRemoteJournal());
    cleanup.push(() => session.close());
    const host = peer();
    session.connect(host);
    await session.request('host', 'state', { ...state });
    const ink = initialAnnotations();
    ink.scene = 0;
    ink.strokes = [
      {
        id: 0,
        color: 'gold',
        points: Array.from({ length: 4096 }, (_, i) => ({
          x: (i % 1000) + 0.125,
          y: (i % 700) + 0.375,
        })),
      },
    ];
    await session.request('host', 'ink', { revision: 1, state: ink });
    const first = new AbortController(),
      second = new AbortController();
    const a = remoteEventResponse(session, 'control', first.signal).body!.getReader();
    const b = remoteEventResponse(session, 'control', second.signal).body!.getReader();
    cleanup.push(() => {
      first.abort();
      second.abort();
    });
    const readInk = async (reader: ReadableStreamDefaultReader<Uint8Array>) => {
      let text = '';
      while (!text.includes('event: presence\n')) {
        const value = await reader.read();
        expect(value.done).toBe(false);
        text += new TextDecoder().decode(value.value);
      }
      return JSON.parse(text.split('event: ink\ndata: ')[1].split('\n\n')[0]);
    };
    expect(await readInk(a)).toEqual({ revision: 1, state: ink });
    expect(await readInk(b)).toEqual({ revision: 1, state: ink });
    first.abort();
    second.abort();
    expect(session.peerCount).toBe(1);
    await Promise.all([a.cancel(), b.cancel()]);
  });
});

describe('bounded remote HTTP input', () => {
  it('rejects a streaming body beyond its limit without trusting Content-Length', async () => {
    let cancelled = false;
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"x":"' + 'x'.repeat(200) + '"}'));
      },
      cancel() {
        cancelled = true;
      },
    });
    const init = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      duplex: 'half' as const,
    };
    const request = new Request('http://localhost/', init);
    await expect(readRemoteJson(request, 100)).rejects.toMatchObject({ status: 413 });
    expect(cancelled).toBe(true);
  });
  it('requires a JSON object and rejects a misleading declared size', async () => {
    const request = (body: string, headers = {}) =>
      new Request('http://localhost/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body,
      });
    await expect(readRemoteJson(request('[]'))).rejects.toBeInstanceOf(RemoteRequestError);
    await expect(
      readRemoteJson(request('{}', { 'Content-Length': '10000' }), 100),
    ).rejects.toMatchObject({ status: 413 });
    await expect(readRemoteJson(request('{"ok":true}'))).resolves.toEqual({ ok: true });
  });
});
