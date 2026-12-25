import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  REMOTE_PATH,
  REMOTE_BODY_LIMIT,
  REMOTE_INK_BODY_LIMIT,
} from '../presentation/remote/protocol.js';
import {
  RemoteSession,
  createMemoryRemoteJournal,
  type RelayPeer,
  type RelayResult,
} from './session.js';
import {
  bearerCredential,
  createRemoteSecret,
  remoteHash,
  remoteRole,
  REMOTE_SESSION_MS,
  type RemoteCredentials,
} from './security.js';

type Session = RemoteCredentials & {
  core: RemoteSession;
  expires: number;
  touched: number;
  expiry: ReturnType<typeof setTimeout>;
};
const reply = (res: ServerResponse, value: RelayResult) => {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(value.status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(value.body));
};
const error = (status: number, message: string): RelayResult => ({
  status,
  body: { error: message },
});

/** Optional same-origin relay. Nothing connects or publishes until the speaker pairs. */
export function createRemoteRelay(options: { publicHost?: string } = {}) {
  const sessions = new Map<string, Session>();
  const close = (id: string, session: Session) => {
    sessions.delete(id);
    clearTimeout(session.expiry);
    session.core.close();
  };
  const read = async (req: IncomingMessage, max = REMOTE_BODY_LIMIT) => {
    if (!req.headers['content-type']?.startsWith('application/json'))
      throw new Error('JSON required');
    const chunks: Buffer[] = [];
    let length = 0;
    const deadline = setTimeout(() => req.destroy(new Error('Request body timed out')), 10000);
    deadline.unref();
    try {
      for await (const chunk of req) {
        length += chunk.length;
        if (length > max) throw new Error('Request too large');
        chunks.push(Buffer.from(chunk));
      }
    } finally {
      clearTimeout(deadline);
    }
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString());
    if (!body || typeof body !== 'object' || Array.isArray(body))
      throw new Error('Object required');
    return body as Record<string, unknown>;
  };
  const middleware = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const path = req.url?.split('?')[0];
    if (!path?.startsWith(REMOTE_PATH + '/')) return next();
    void (async () => {
      const origin = req.headers.origin;
      const site = req.headers['sec-fetch-site'];
      if (
        (origin && new URL(origin).host !== req.headers.host) ||
        (site && site !== 'same-origin' && site !== 'none')
      )
        return reply(res, error(403, 'Wrong origin'));
      const url = new URL(req.url!, 'http://relay.invalid');
      const id = url.searchParams.get('id') ?? '';
      const route = path.slice(REMOTE_PATH.length + 1);
      if (url.searchParams.has('token')) return reply(res, error(403, 'Use Authorization header'));
      if (route === 'session' && req.method === 'POST') {
        await read(req);
        for (const [key, session] of sessions)
          if (
            session.expires <= Date.now() ||
            (!session.core.peerCount && Date.now() - session.touched > 120000)
          )
            close(key, session);
        if (sessions.size >= 32) return reply(res, error(429, 'Too many active sessions'));
        const key = createRemoteSecret(),
          host = createRemoteSecret(),
          control = createRemoteSecret();
        const session: Session = {
          hostHash: remoteHash(host),
          controlHash: remoteHash(control),
          core: new RemoteSession(createMemoryRemoteJournal()),
          expires: Date.now() + REMOTE_SESSION_MS,
          touched: Date.now(),
          expiry: setTimeout(() => close(key, session), REMOTE_SESSION_MS),
        };
        session.expiry.unref();
        sessions.set(key, session);
        return reply(res, {
          status: 201,
          body: { id: key, host, control, publicHost: options.publicHost },
        });
      }
      const session = sessions.get(id);
      if (session && session.expires <= Date.now()) close(id, session);
      const role =
        session &&
        !session.core.closed &&
        remoteRole(bearerCredential(req.headers.authorization), session);
      if (!session || !role) return reply(res, error(403, 'Pairing expired or invalid'));
      session.touched = Date.now();
      if (route === 'events' && req.method === 'GET') {
        const start = () => {
          if (res.headersSent) return;
          res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-store, no-transform',
            'X-Accel-Buffering': 'no',
            'X-Content-Type-Options': 'nosniff',
          });
          res.write(': connected\n\n');
        };
        const peer: RelayPeer = {
          role,
          send(frame) {
            if (res.destroyed || res.writableEnded) return;
            if (res.writableLength + frame.byteLength > REMOTE_INK_BODY_LIMIT + REMOTE_BODY_LIMIT) {
              res.destroy();
              return;
            }
            start();
            res.write(frame);
          },
          close: (flush) => {
            if (flush) res.end();
            else res.destroy();
          },
        };
        res.once('close', () => {
          session.core.disconnect(peer);
          session.touched = Date.now();
        });
        const denied = session.core.connect(peer);
        if (denied) return reply(res, denied);
        start();
        return;
      }
      if (req.method !== 'POST') return reply(res, error(405, 'Method not allowed'));
      const body = await read(
        req,
        role === 'host' && route === 'ink' ? REMOTE_INK_BODY_LIMIT : REMOTE_BODY_LIMIT,
      );
      if (sessions.get(id) !== session) return reply(res, error(403, 'Session ended'));
      const abort = new AbortController();
      const cancel = () => abort.abort();
      res.once('close', cancel);
      try {
        const value = await session.core.request(role, route, body, abort.signal);
        if (session.core.closed) close(id, session);
        reply(res, value);
      } finally {
        res.removeListener('close', cancel);
      }
    })().catch(() => {
      if (!res.headersSent) reply(res, error(400, 'Invalid remote request'));
      else res.end();
    });
  };
  return {
    middleware,
    destroy: () => {
      for (const [id, session] of sessions) close(id, session);
    },
  };
}

export {
  RemoteSession,
  createMemoryRemoteJournal,
  type RemoteSessionJournal,
  type RelayPeer,
  type RelayResult,
} from './session.js';
export {
  readRemoteJson,
  remoteEventResponse,
  remoteJson,
  remoteHttpError,
  RemoteRequestError,
} from './http.js';
