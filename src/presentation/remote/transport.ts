import {
  REMOTE_PATH,
  REMOTE_QUEUE_LIMIT,
  REMOTE_QUEUE_MS,
  REMOTE_REQUEST_MS,
  type RemoteCommand,
} from './protocol.js';

export const remoteEndpoint = (route: string, id?: string) =>
  `${REMOTE_PATH}/${route}${id ? `?id=${encodeURIComponent(id)}` : ''}`;
export const remoteId = () =>
  [...crypto.getRandomValues(new Uint32Array(4))].map((n) => n.toString(16)).join('-');
export class RemoteHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function remotePost(
  route: string,
  body: unknown,
  id?: string,
  token?: string,
  options: { signal?: AbortSignal; timeout?: number } = {},
) {
  const timeout = AbortSignal.timeout(options.timeout ?? REMOTE_REQUEST_MS);
  const signal = options.signal ? AbortSignal.any([timeout, options.signal]) : timeout;
  const response = await fetch(remoteEndpoint(route, id), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
    cache: 'no-store',
    mode: 'same-origin',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    keepalive: route === 'close' || route === 'disconnect',
    signal,
  });
  if (!response.ok)
    throw new RemoteHttpError(
      response.status,
      response.status === 403
        ? 'Pairing expired. Create a new link from the deck.'
        : response.status === 409
          ? 'Remote control expired. Reconnecting…'
          : 'The audience did not confirm the command. Use local controls while reconnecting.',
    );
  return response.json();
}

/** At most one command is in flight. An uncertain outcome invalidates the
 * whole queue; subsequent commands can only use a fresh connection. */
export function createRemoteCommandQueue(options: {
  send(command: RemoteCommand, nonce: string, lease: string, signal: AbortSignal): Promise<boolean>;
  failed(): void;
  now?: () => number;
}) {
  type Item = {
    command: RemoteCommand;
    nonce: string;
    lease: string;
    created: number;
    resolve(value: boolean): void;
  };
  const now = options.now ?? (() => performance.now());
  const pending: Item[] = [];
  let active: AbortController | undefined,
    epoch = 0,
    running = false;
  const reset = () => {
    epoch++;
    active?.abort();
    for (const item of pending.splice(0)) item.resolve(false);
  };
  const fail = () => {
    reset();
    options.failed();
  };
  const drain = async () => {
    if (running) return;
    running = true;
    try {
      while (pending.length) {
        const item = pending.shift()!;
        if (now() - item.created > REMOTE_QUEUE_MS) {
          item.resolve(false);
          fail();
          break;
        }
        const turn = epoch,
          request = new AbortController();
        active = request;
        try {
          const accepted = await options.send(item.command, item.nonce, item.lease, request.signal);
          item.resolve(turn === epoch && accepted);
          if (turn === epoch && !accepted) fail();
        } catch {
          item.resolve(false);
          if (turn === epoch) fail();
        } finally {
          if (active === request) active = undefined;
        }
      }
    } finally {
      running = false;
    }
  };
  return {
    push(command: RemoteCommand, nonce: string, lease: string): Promise<boolean> {
      if (pending.length >= REMOTE_QUEUE_LIMIT) {
        fail();
        return Promise.resolve(false);
      }
      const result = new Promise<boolean>((resolve) =>
        pending.push({ command, nonce, lease, created: now(), resolve }),
      );
      void drain();
      return result;
    },
    reset,
  };
}
