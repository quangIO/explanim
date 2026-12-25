import {
  REMOTE_REQUEST_MS,
  REMOTE_INK_BODY_LIMIT,
  REMOTE_BODY_LIMIT,
  validRemoteId,
} from './protocol.js';
import { remoteEndpoint, remotePost } from './transport.js';

const STREAM_IDLE_MS = 25000;
const FRAME_LIMIT = REMOTE_INK_BODY_LIMIT + REMOTE_BODY_LIMIT;

/** EventSource semantics over fetch, so bearer credentials never enter a URL.
 * A stalled stream reconnects even when TCP has not noticed the lost peer. */
export class RemoteEventStream extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  #readyState = RemoteEventStream.CONNECTING;
  #closed = false;
  #abort?: AbortController;
  #retry?: ReturnType<typeof setTimeout>;
  #retryDelay = 500;
  #connection?: { id: string; attempt: AbortController };

  constructor(
    private readonly id: string,
    private readonly credential: string,
  ) {
    super();
    void this.#connect();
  }

  get readyState() {
    return this.#readyState;
  }

  close() {
    this.#closed = true;
    this.#readyState = RemoteEventStream.CLOSED;
    clearTimeout(this.#retry);
    this.#retry = undefined;
    this.#disconnect();
    this.#abort?.abort();
  }

  #disconnect(attempt?: AbortController) {
    const connection = this.#connection;
    if (!connection || (attempt && connection.attempt !== attempt)) return;
    this.#connection = undefined;
    void remotePost('disconnect', { connection: connection.id }, this.id, this.credential, {
      timeout: 2500,
    }).catch(() => {});
  }

  #message(event: string, data: string, attempt: AbortController) {
    if (event !== 'heartbeat') {
      this.dispatchEvent(new MessageEvent(event, { data }));
      return;
    }
    const value: unknown = JSON.parse(data);
    if (
      !value ||
      typeof value !== 'object' ||
      !('connection' in value) ||
      !('challenge' in value) ||
      !validRemoteId(value.connection) ||
      !validRemoteId(value.challenge)
    )
      throw new Error('Invalid connection challenge');
    if (this.#connection?.attempt === attempt && this.#connection.id !== value.connection)
      throw new Error('Connection identity changed');
    this.#connection = { id: value.connection, attempt };
    void remotePost('heartbeat', value, this.id, this.credential, {
      signal: attempt.signal,
      timeout: 3500,
    }).catch(() => {
      if (this.#abort === attempt && !this.#closed) attempt.abort();
    });
  }

  async #connect() {
    if (this.#closed) return;
    const abort = new AbortController();
    this.#abort = abort;
    let deadline = setTimeout(() => abort.abort(), REMOTE_REQUEST_MS);
    let terminal = false;
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    try {
      const response = await fetch(remoteEndpoint('events', this.id), {
        headers: { Accept: 'text/event-stream', Authorization: `Bearer ${this.credential}` },
        cache: 'no-store',
        mode: 'same-origin',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: abort.signal,
      });
      clearTimeout(deadline);
      terminal = response.status === 401 || response.status === 403 || response.status === 410;
      if (
        !response.ok ||
        !response.headers.get('content-type')?.startsWith('text/event-stream') ||
        !response.body
      )
        throw new Error('Remote stream unavailable');
      this.#readyState = RemoteEventStream.OPEN;
      this.#retryDelay = 500;
      this.dispatchEvent(new Event('open'));
      reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '',
        event = 'message',
        data: string[] = [],
        frameLength = 0;
      while (!this.#closed) {
        deadline = setTimeout(() => abort.abort(), STREAM_IDLE_MS);
        const chunk = await reader.read();
        clearTimeout(deadline);
        if (chunk.done) throw new Error('Remote stream ended');
        buffer += decoder.decode(chunk.value, { stream: true });
        if (buffer.length + frameLength > FRAME_LIMIT) throw new Error('Remote event too large');
        let end: number;
        while ((end = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, end).replace(/\r$/, '');
          buffer = buffer.slice(end + 1);
          if (line === '') {
            if (data.length) this.#message(event, data.join('\n'), abort);
            event = 'message';
            data = [];
            frameLength = 0;
          } else if (line.startsWith('event:')) event = line.slice(6).trimStart();
          else if (line.startsWith('data:')) {
            const value = line.slice(5).replace(/^ /, '');
            data.push(value);
            frameLength += value.length;
          }
          if (this.#closed) break;
        }
      }
    } catch {
      if (this.#closed) return;
      this.#readyState = terminal ? RemoteEventStream.CLOSED : RemoteEventStream.CONNECTING;
      if (terminal) this.#closed = true;
      this.dispatchEvent(new Event('error'));
      if (!this.#closed) {
        this.#retry = setTimeout(() => {
          this.#retry = undefined;
          void this.#connect();
        }, this.#retryDelay);
        this.#retryDelay = Math.min(8000, this.#retryDelay * 2);
      }
    } finally {
      clearTimeout(deadline);
      this.#disconnect(abort);
      await reader?.cancel().catch(() => {});
      if (this.#abort === abort) this.#abort = undefined;
    }
  }
}
