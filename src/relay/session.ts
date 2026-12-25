import { applyAnnotation } from '../presentation/annotationState.js';
import {
  REMOTE_ACK_MS,
  REMOTE_LEASE_MS,
  REMOTE_RECEIPT_LIMIT,
  REMOTE_CONNECTION_PULSE_MS,
  REMOTE_CONNECTION_TIMEOUT_MS,
  remoteCommandKey,
  validRemoteCommand,
  validRemoteId,
  validRemoteInk,
  validRemoteState,
  type RemoteInk,
  type RemoteState,
} from '../presentation/remote/protocol.js';
import { createRemoteSecret, remoteHash, type RemoteRole } from './security.js';

export type RelayResult = { status: number; body: unknown };
export type StoredCommand = {
  created: number;
  fingerprint: string;
  annotation: boolean;
  result?: RelayResult;
};
/** Synchronous writes let a Durable Object persist a decision before emitting it. */
export interface RemoteSessionJournal {
  epoch(): number;
  advanceEpoch(): number;
  command(nonce: string): StoredCommand | undefined;
  saveCommand(nonce: string, command: StoredCommand): void;
  pruneCommands(before: number): void;
  commandCount(): number;
}
export interface RelayPeer {
  role: RemoteRole;
  send(frame: Uint8Array): void;
  close(flush?: boolean): void;
}
type PeerConnection = {
  id: string;
  peer: RelayPeer;
  validUntil: number;
  challenges: Map<string, number>;
  timer?: ReturnType<typeof setInterval>;
};
type PendingCommand = {
  waiters: Set<(result: RelayResult) => void>;
  timer: ReturnType<typeof setTimeout>;
};
const result = (status: number, body: unknown): RelayResult => ({ status, body });
const failure = (status: number, error: string) => result(status, { error });
const ok = () => result(200, { ok: true });
const encoder = new TextEncoder();
export const remoteEventFrame = (event: string, data: unknown) =>
  encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

export function createMemoryRemoteJournal(): RemoteSessionJournal {
  let epoch = 0;
  const commands = new Map<string, StoredCommand>();
  return {
    epoch: () => epoch,
    advanceEpoch: () => ++epoch,
    command: (nonce) => commands.get(nonce),
    saveCommand: (nonce, command) => void commands.set(nonce, command),
    pruneCommands(before) {
      for (const [nonce, command] of commands) if (command.created < before) commands.delete(nonce);
    },
    commandCount: () => commands.size,
  };
}

/** Shared command ordering, leases, deduplication and annotation state. */
export class RemoteSession {
  readonly #peers = new Set<RelayPeer>();
  readonly #pending = new Map<string, PendingCommand>();
  readonly #connections = new Map<string, PeerConnection>();
  readonly #peerIds = new Map<RelayPeer, string>();
  readonly #leases = new Map<string, number>();
  #state?: RemoteState;
  #ink?: RemoteInk;
  #closed = false;

  constructor(private readonly journal: RemoteSessionJournal) {}

  get closed() {
    return this.#closed;
  }
  get peerCount() {
    return this.#peers.size;
  }
  #send(peer: RelayPeer, event: string, data: unknown) {
    peer.send(remoteEventFrame(event, data));
  }
  #broadcast(event: string, data: unknown, role?: RemoteRole) {
    const frame = remoteEventFrame(event, data);
    for (const peer of this.#peers) if (!role || peer.role === role) peer.send(frame);
  }
  #presence() {
    this.#broadcast('presence', {
      host: [...this.#peers].some((peer) => peer.role === 'host'),
      controllers: [...this.#peers].filter((peer) => peer.role === 'control').length,
      controlEpoch: this.journal.epoch(),
    });
  }
  #finish(nonce: string, value: RelayResult) {
    const record = this.journal.command(nonce);
    if (!record || record.result?.status === 200) return;
    this.journal.saveCommand(nonce, { ...record, result: value });
    const pending = this.#pending.get(nonce);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.#pending.delete(nonce);
    for (const resolve of pending.waiters) resolve(value);
    pending.waiters.clear();
  }
  #interrupt(error: string) {
    this.#leases.clear();
    for (const nonce of this.#pending.keys()) this.#finish(nonce, failure(409, error));
  }
  #remove(peer: RelayPeer) {
    if (!this.#peers.delete(peer)) return false;
    const id = this.#peerIds.get(peer);
    this.#peerIds.delete(peer);
    if (id) {
      clearInterval(this.#connections.get(id)?.timer);
      this.#connections.delete(id);
    }
    return true;
  }
  #pulse(connection: PeerConnection) {
    if (this.#closed || this.#connections.get(connection.id) !== connection) return;
    const now = Date.now();
    if (connection.validUntil <= now) {
      this.disconnect(connection.peer);
      connection.peer.close();
      return;
    }
    for (const [nonce, issued] of connection.challenges)
      if (issued + REMOTE_CONNECTION_TIMEOUT_MS <= now) connection.challenges.delete(nonce);
    const challenge = createRemoteSecret();
    connection.challenges.set(challenge, now);
    this.#send(connection.peer, 'heartbeat', { connection: connection.id, challenge });
  }

  connect(peer: RelayPeer): RelayResult | undefined {
    if (this.#closed) return failure(403, 'Session ended');
    if (peer.role === 'host') {
      for (const old of this.#peers)
        if (old.role === 'host') {
          this.#remove(old);
          old.close();
          this.#interrupt('Audience reconnected');
        }
    }
    if (this.#peers.size >= 8) return failure(409, 'Connection limit reached');
    if (peer.role === 'host' || ![...this.#peers].some((p) => p.role === 'control')) {
      this.journal.advanceEpoch();
      this.#leases.clear();
    }
    this.#peers.add(peer);
    const connection: PeerConnection = {
      id: createRemoteSecret(),
      peer,
      validUntil: Date.now() + REMOTE_CONNECTION_TIMEOUT_MS,
      challenges: new Map(),
    };
    this.#connections.set(connection.id, connection);
    this.#peerIds.set(peer, connection.id);
    connection.timer = setInterval(() => this.#pulse(connection), REMOTE_CONNECTION_PULSE_MS);
    connection.timer.unref?.();
    this.#pulse(connection);
    if (peer.role === 'control') {
      if (this.#state) this.#send(peer, 'state', this.#state);
      if (this.#ink) this.#send(peer, 'ink', this.#ink);
      const lease = [...this.#leases].reverse().find(([, expires]) => expires > Date.now());
      if (lease)
        this.#send(peer, 'lease', {
          lease: lease[0],
          epoch: this.journal.epoch(),
          validForMs: lease[1] - Date.now(),
        });
    }
    this.#presence();
  }

  disconnect(peer: RelayPeer) {
    if (!this.#remove(peer) || this.#closed) return;
    if (peer.role === 'host') this.#interrupt('Audience disconnected');
    if (peer.role === 'control' && ![...this.#peers].some((p) => p.role === 'control')) {
      this.journal.advanceEpoch();
      this.#leases.clear();
    }
    this.#presence();
  }

  close() {
    if (this.#closed) return;
    this.#closed = true;
    this.#leases.clear();
    for (const nonce of this.#pending.keys()) this.#finish(nonce, failure(403, 'Session ended'));
    this.#broadcast('closed', {});
    for (const peer of this.#peers) {
      this.#remove(peer);
      peer.close(true);
    }
    this.#state = this.#ink = undefined;
  }

  #wait(nonce: string, signal?: AbortSignal): Promise<RelayResult> | RelayResult {
    const record = this.journal.command(nonce)!;
    if (record.result) return record.result;
    const pending = this.#pending.get(nonce);
    // The object restarted after dispatch. The audience might have executed
    // the command. Never send it again; a late audience receipt can settle it.
    if (!pending) {
      const interrupted = failure(409, 'Previous command outcome is unknown');
      this.#finish(nonce, interrupted);
      return interrupted;
    }
    if (signal?.aborted) return failure(499, 'Request cancelled');
    if (pending.waiters.size >= 8) return failure(429, 'Too many duplicate requests');
    return new Promise<RelayResult>((resolve) => {
      const done = (value: RelayResult) => {
        signal?.removeEventListener('abort', abort);
        pending.waiters.delete(done);
        resolve(value);
      };
      const abort = () => done(failure(499, 'Request cancelled'));
      pending.waiters.add(done);
      signal?.addEventListener('abort', abort, { once: true });
    });
  }

  async request(
    role: RemoteRole,
    route: string,
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<RelayResult> {
    if (this.#closed) return failure(403, 'Session ended');
    if (signal?.aborted) return failure(499, 'Request cancelled');
    if (route === 'status') return ok();
    if (route === 'heartbeat' && validRemoteId(body.connection) && validRemoteId(body.challenge)) {
      const connection = this.#connections.get(body.connection);
      const issued = connection?.challenges.get(body.challenge);
      if (
        !connection ||
        connection.peer.role !== role ||
        issued === undefined ||
        issued + REMOTE_CONNECTION_TIMEOUT_MS <= Date.now()
      )
        return failure(409, 'Connection expired');
      connection.challenges.delete(body.challenge);
      connection.validUntil = Math.max(
        connection.validUntil,
        issued + REMOTE_CONNECTION_TIMEOUT_MS,
      );
      return ok();
    }
    if (route === 'disconnect' && validRemoteId(body.connection)) {
      const connection = this.#connections.get(body.connection);
      if (!connection) return ok();
      if (connection.peer.role !== role) return failure(403, 'Wrong connection role');
      this.disconnect(connection.peer);
      connection.peer.close();
      return ok();
    }
    if (route === 'lease' && role === 'host' && validRemoteId(body.lease)) {
      if (body.epoch !== this.journal.epoch()) return failure(409, 'Controller connection changed');
      for (const [key, expires] of this.#leases)
        if (expires <= Date.now()) this.#leases.delete(key);
      this.#leases.set(body.lease, Date.now() + REMOTE_LEASE_MS);
      this.#broadcast(
        'lease',
        { lease: body.lease, epoch: this.journal.epoch(), validForMs: REMOTE_LEASE_MS },
        'control',
      );
      return ok();
    }
    if (
      route === 'ack' &&
      role === 'host' &&
      validRemoteId(body.nonce) &&
      typeof body.accepted === 'boolean' &&
      (body.inkRevision === undefined ||
        (Number.isSafeInteger(body.inkRevision) && Number(body.inkRevision) >= 0))
    ) {
      const record = this.journal.command(body.nonce);
      if (!record) return failure(404, 'Unknown command');
      if (record.annotation && body.accepted && body.inkRevision === undefined)
        return failure(400, 'Missing ink revision');
      const receipt = {
        nonce: body.nonce,
        accepted: body.accepted,
        ...(body.inkRevision === undefined ? {} : { inkRevision: body.inkRevision }),
      };
      if (
        record.result?.status === 200 &&
        JSON.stringify(record.result.body) !== JSON.stringify(receipt)
      )
        return failure(409, 'Conflicting receipt');
      this.#finish(body.nonce, result(200, receipt));
      return ok();
    }
    if (route === 'state' && role === 'host' && validRemoteState(body)) {
      if (this.#state && body.revision < this.#state.revision) return failure(409, 'Stale state');
      this.#state = body;
      this.#broadcast('state', body, 'control');
      return ok();
    }
    if (
      route === 'ink' &&
      role === 'host' &&
      this.#state &&
      validRemoteInk(body, this.#state.size)
    ) {
      if ('state' in body && body.state) {
        if (body.revision < (this.#ink?.revision ?? -1))
          return failure(409, 'Stale annotation state');
        this.#ink = { revision: body.revision, state: body.state, acks: body.acks };
      } else if ('action' in body && body.action) {
        if (!this.#ink || body.revision !== this.#ink.revision + 1)
          return failure(409, 'Annotation revision gap');
        applyAnnotation(this.#ink.state, body.action);
        this.#ink.revision = body.revision;
      } else if (!this.#ink || body.revision !== this.#ink.revision)
        return failure(409, 'Annotation revision gap');
      this.#broadcast('ink', body, 'control');
      return ok();
    }
    if (
      route === 'command' &&
      role === 'control' &&
      validRemoteId(body.nonce) &&
      validRemoteId(body.lease) &&
      validRemoteCommand(body.command, this.#state?.size)
    ) {
      const record = this.journal.command(body.nonce);
      const fingerprint = remoteHash(remoteCommandKey(body.command));
      if (record && record.fingerprint !== fingerprint) return failure(409, 'Command nonce reused');
      if (!record) {
        const host = [...this.#peers].find((peer) => peer.role === 'host');
        if (!host || (this.#leases.get(body.lease) ?? 0) <= Date.now())
          return failure(409, 'Control lease expired');
        this.journal.pruneCommands(Date.now() - 30000);
        if (this.journal.commandCount() >= REMOTE_RECEIPT_LIMIT)
          return failure(429, 'Command limit reached');
        this.journal.saveCommand(body.nonce, {
          created: Date.now(),
          fingerprint,
          annotation: body.command.action === 'annotate',
        });
        const nonce = body.nonce;
        const timer = setTimeout(
          () => this.#finish(nonce, failure(504, 'Audience did not acknowledge command')),
          REMOTE_ACK_MS,
        );
        timer.unref?.();
        this.#pending.set(nonce, { waiters: new Set(), timer });
        this.#send(host, 'command', { nonce, lease: body.lease, command: body.command });
      }
      return this.#wait(body.nonce, signal);
    }
    if (route === 'close' && role === 'host') {
      this.close();
      return ok();
    }
    return failure(400, 'Invalid remote request');
  }
}
