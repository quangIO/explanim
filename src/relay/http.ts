import { RemoteSession, type RelayPeer, type RelayResult } from './session.js';
import { REMOTE_BODY_LIMIT, REMOTE_INK_BODY_LIMIT } from '../presentation/remote/protocol.js';
import type { RemoteRole } from './security.js';

const jsonHeaders = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};
export const remoteJson = ({ status, body }: RelayResult) =>
  Response.json(body, { status, headers: jsonHeaders });
export const remoteHttpError = (status: number, error: string) =>
  remoteJson({ status, body: { error } });

export class RemoteRequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Read only bounded JSON objects, including when Content-Length is absent. */
export async function readRemoteJson(request: Request, max = REMOTE_BODY_LIMIT) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? ''))
    throw new RemoteRequestError(415, 'JSON required');
  const declared = request.headers.get('content-length');
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > max))
    throw new RemoteRequestError(413, 'Request too large');
  if (!request.body) throw new RemoteRequestError(400, 'JSON required');
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0,
    timedOut = false;
  const deadline = setTimeout(() => {
    timedOut = true;
    void reader.cancel().catch(() => {});
  }, 10000);
  try {
    for (;;) {
      const chunk = await reader.read();
      if (timedOut) throw new RemoteRequestError(408, 'Request body timed out');
      if (chunk.done) break;
      length += chunk.value.byteLength;
      if (length > max) throw new RemoteRequestError(413, 'Request too large');
      chunks.push(chunk.value);
    }
  } finally {
    clearTimeout(deadline);
    await reader.cancel().catch(() => {});
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new RemoteRequestError(400, 'Invalid JSON');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new RemoteRequestError(400, 'Object required');
  return value as Record<string, unknown>;
}

/** Stream relay events with bounded buffering and backpressure.
 * Keep one shared frame in the queue and copy only the chunk being consumed. */
export function remoteEventResponse(session: RemoteSession, role: RemoteRole, signal: AbortSignal) {
  if (signal.aborted) return remoteHttpError(499, 'Request cancelled');
  const queue: Array<{ frame: Uint8Array; offset: number }> = [];
  let queuedBytes = 0,
    ending = false,
    stopped = false;
  let controller: ReadableByteStreamController;
  let demand: (() => void) | undefined;
  let closeDeadline: ReturnType<typeof setTimeout> | undefined;
  let peer: RelayPeer;
  const cleanup = () => {
    clearTimeout(closeDeadline);
    signal.removeEventListener('abort', abort);
    if (peer) session.disconnect(peer);
  };
  const finish = (discard = false) => {
    if (stopped) return;
    if (!discard && queue.length) {
      ending = true;
      return;
    }
    stopped = true;
    queue.splice(0);
    queuedBytes = 0;
    try {
      controller.close();
    } catch {
      /* The consumer may already have cancelled. */
    }
    const waiting = demand;
    demand = undefined;
    waiting?.();
    cleanup();
  };
  const pump = () => {
    if (!demand || stopped) return;
    const item = queue[0];
    if (!item) {
      if (ending) finish();
      return;
    }
    const end = Math.min(item.frame.byteLength, item.offset + 64 * 1024);
    const bytes = item.frame.slice(item.offset, end);
    queuedBytes -= bytes.byteLength;
    item.offset = end;
    if (end === item.frame.byteLength) queue.shift();
    const waiting = demand;
    demand = undefined;
    try {
      controller.enqueue(bytes);
    } catch {
      finish(true);
    }
    waiting();
  };
  const push = (frame: Uint8Array) => {
    if (stopped || ending) return;
    if (queuedBytes + frame.byteLength > REMOTE_INK_BODY_LIMIT + REMOTE_BODY_LIMIT) {
      finish(true);
      return;
    }
    queue.push({ frame, offset: 0 });
    queuedBytes += frame.byteLength;
    pump();
  };
  const abort = () => finish(true);
  const source: UnderlyingByteSource = {
    type: 'bytes',
    start(value) {
      controller = value;
    },
    pull() {
      return new Promise<void>((resolve) => {
        demand = resolve;
        pump();
      });
    },
    cancel() {
      finish(true);
    },
  };
  const stream = new ReadableStream(source);
  peer = {
    role,
    send: push,
    close: (flush) => {
      if (!flush) return finish(true);
      ending = true;
      pump();
      if (!stopped) closeDeadline = setTimeout(() => finish(true), 1000);
    },
  };
  signal.addEventListener('abort', abort, { once: true });
  push(new TextEncoder().encode(': connected\n\n'));
  const denied = session.connect(peer);
  if (denied) {
    finish(true);
    return remoteJson(denied);
  }
  return new Response(stream, {
    headers: {
      ...jsonHeaders,
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}
