import type { Deck } from '../../core/deck.js';
import type { Scene } from '../../core/types.js';
import QRCode from 'qrcode';
import type { VideoAction, VideoState } from '../video/state.js';
import { presenterNotes } from '../presenter.js';
import type { AnnotationAction, AnnotationState } from '../annotationState.js';
import { remoteId, remotePost as post } from './transport.js';
import { RemoteEventStream } from './events.js';
import {
  REMOTE_LEASE_MS,
  REMOTE_RENEW_MS,
  REMOTE_RECEIPT_LIMIT,
  validRemoteId,
  validRemoteCommand,
  validRemoteState,
  type RemoteState,
  type RemoteInkUpdate,
} from './protocol.js';

type Pair = { id: string; host: string; control: string; publicHost?: string };
export interface RemoteAnnotationBridge {
  snapshot(): AnnotationState;
  apply(action: AnnotationAction, nonce?: string): boolean;
}
function pairingLink(pair: Pair) {
  const url = new URL(location.href);
  if (pair.publicHost && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    url.hostname = pair.publicHost;
  url.search = '?view=remote';
  url.hash = `r=${pair.id}.${pair.control}`;
  return url.href;
}

/** The audience is authoritative. Network work never blocks its local controls. */
export function installRemoteHost(
  deck: Deck,
  mount: HTMLElement,
  options: {
    scenes?: readonly Scene[];
    annotations: RemoteAnnotationBridge;
    video?: { snapshot(): VideoState | undefined; apply(action: VideoAction): boolean };
    curtain?: { snapshot(): boolean; apply(visible: boolean): boolean };
    report?(message: string): void;
  },
) {
  const { scenes, annotations } = options;
  let pair: Pair | undefined,
    source: RemoteEventStream | undefined,
    disposed = false,
    generation = 0;
  let creating: Promise<void> | undefined,
    renewing = false,
    publishing = false;
  let healthy = false,
    remoteInkActive = false,
    controllers = 0,
    controlEpoch = -1;
  let stateRevision = 0,
    inkRevision = 0,
    sentInkRevision = -1;
  let stateDirty = false,
    fullInk = false;
  const inkQueue: RemoteInkUpdate[] = [],
    acknowledged: string[] = [];
  const leases = new Map<string, number>();
  const completed = new Map<string, { at: number; accepted: boolean; inkRevision?: number }>();
  let renewal: ReturnType<typeof setInterval> | undefined;
  const dialog = document.createElement('dialog');
  dialog.className = 'remote-pairing';
  dialog.innerHTML = /* HTML */ `
    <form method="dialog">
      <h2>Remote control</h2>
      <button class="remote-dismiss" aria-label="Close">×</button>
    </form>
    <p data-remote-status role="status">Creating a private link…</p>
    <img
      class="remote-pair-qr"
      data-remote-qr
      hidden
      alt="Scan to open the private remote control link"
    />
    <label>
      Scan the code or open this link on your phone
      <input data-remote-link readonly spellcheck="false" />
    </label>
    <div class="remote-pair-actions">
      <button type="button" data-remote-copy>Copy link</button>
      <button type="button" data-remote-end>End session</button>
    </div>
    <p class="remote-local-hint">Shift+R immediately returns control to this computer.</p>
  `;
  mount.append(dialog);
  const status = dialog.querySelector<HTMLElement>('[data-remote-status]')!;
  const link = dialog.querySelector<HTMLInputElement>('[data-remote-link]')!;
  const qr = dialog.querySelector<HTMLImageElement>('[data-remote-qr]')!;
  const report = (message: string) => {
    status.textContent = message;
  };
  const remember = (nonce?: string) => {
    if (!nonce) return;
    acknowledged.push(nonce);
    if (acknowledged.length > REMOTE_RECEIPT_LIMIT) acknowledged.shift();
  };
  const state = (): RemoteState => ({
    revision: stateRevision,
    ...deck.position,
    title: deck.catalog[deck.position.scene]?.title ?? '',
    notes: scenes?.[deck.position.scene]
      ? presenterNotes(scenes[deck.position.scene], deck.position.step)
      : '',
    size: deck.size,
    catalog: deck.catalog.map(({ title, steps }) => ({ title, steps })),
    video: options.video?.snapshot(),
    curtained: options.curtain?.snapshot(),
  });
  const inkSnapshot = () => ({
    revision: inkRevision,
    state: annotations.snapshot(),
    acks: [...acknowledged],
  });
  const suspend = () => {
    const wasHealthy = healthy;
    healthy = false;
    leases.clear();
    if (remoteInkActive) {
      remoteInkActive = false;
      annotations.apply({ type: 'off' });
    }
    report('Remote reconnecting. Local controls are available.');
    if (wasHealthy)
      options.report?.(
        'Remote connection lost. Use local controls, or Shift+R to end the session.',
      );
  };
  const publish = async () => {
    if (publishing || !pair || source?.readyState !== RemoteEventStream.OPEN) return;
    const current = pair;
    publishing = true;
    try {
      while (pair === current && source?.readyState === RemoteEventStream.OPEN) {
        if (stateDirty) {
          stateDirty = false;
          const value = state();
          if (validRemoteState(value))
            await post('state', value, current.id, current.host, { timeout: 4000 });
        } else if (fullInk || inkQueue.length) {
          const packet = fullInk ? inkSnapshot() : inkQueue.shift()!;
          if (fullInk) {
            fullInk = false;
            inkQueue.splice(0);
          }
          if ('action' in packet && packet.revision <= sentInkRevision) continue;
          await post('ink', packet, current.id, current.host, { timeout: 4000 });
          sentInkRevision = Math.max(sentInkRevision, packet.revision);
        } else break;
      }
    } catch {
      if (pair === current) {
        stateDirty = fullInk = true;
        inkQueue.splice(0);
        suspend();
      }
    } finally {
      publishing = false;
      if (pair && pair !== current) void publish();
    }
  };
  const publishInk = (packet: RemoteInkUpdate) => {
    if (!pair) return;
    if (!fullInk) {
      if (inkQueue.length >= 32) {
        fullInk = true;
        inkQueue.splice(0);
      } else inkQueue.push(packet);
    }
    void publish();
  };
  const renew = async () => {
    if (renewing || !pair || controlEpoch < 0 || source?.readyState !== RemoteEventStream.OPEN)
      return;
    const current = pair,
      lease = remoteId(),
      epoch = controlEpoch,
      turn = generation;
    renewing = true;
    for (const [id, expiry] of leases) if (expiry <= performance.now()) leases.delete(id);
    leases.set(lease, performance.now() + REMOTE_LEASE_MS);
    try {
      await post('lease', { lease, epoch }, current.id, current.host, { timeout: 3500 });
      if (pair !== current || turn !== generation || !leases.has(lease)) return;
      healthy = true;
      report(
        controllers
          ? `${controllers} remote${controllers === 1 ? '' : 's'} connected`
          : 'Ready to connect',
      );
      void publish();
    } catch {
      if (pair === current && turn === generation) suspend();
    } finally {
      renewing = false;
      if (pair === current && epoch !== controlEpoch) void renew();
    }
  };
  const stopProgress = deck.onProgress(() => {
    stateRevision++;
    stateDirty = true;
    void publish();
  });
  const end = (local = false) => {
    generation++;
    const old = pair;
    pair = undefined;
    healthy = false;
    controllers = 0;
    controlEpoch = -1;
    leases.clear();
    completed.clear();
    inkQueue.splice(0);
    clearInterval(renewal);
    renewal = undefined;
    source?.close();
    source = undefined;
    if (remoteInkActive) {
      remoteInkActive = false;
      annotations.apply({ type: 'off' });
    }
    if (old) void post('close', {}, old.id, old.host).catch(() => {});
    link.value = '';
    qr.hidden = true;
    qr.removeAttribute('src');
    report('Session ended. Press R to create a new link.');
    if (local) {
      dialog.close();
      options.report?.('Remote control ended. Continue with the keyboard or presenter window.');
    }
  };
  const create = async () => {
    const turn = generation;
    const next: Pair = await post('session', {});
    const url = pairingLink(next);
    // Keep credentials local. A QR rendering failure must not prevent pairing by link.
    const code = await QRCode.toString(url, {
      type: 'svg',
      errorCorrectionLevel: 'M',
      margin: 4,
      width: 296,
    }).catch(() => '');
    if (disposed || turn !== generation) {
      void post('close', {}, next.id, next.host).catch(() => {});
      return;
    }
    pair = next;
    sentInkRevision = -1;
    link.value = url;
    if (code) qr.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(code)}`;
    qr.hidden = !code;
    const connection = new RemoteEventStream(next.id, next.host);
    source = connection;
    connection.addEventListener('open', () => {
      if (pair !== next) return;
      leases.clear();
      stateDirty = fullInk = true;
      inkQueue.splice(0);
      void publish();
      void renew();
    });
    connection.addEventListener('presence', (e) => {
      if (pair !== next) return;
      const presence = JSON.parse((e as MessageEvent).data);
      const count = presence.controllers;
      const changed = controlEpoch !== presence.controlEpoch;
      if (changed) {
        controlEpoch = presence.controlEpoch;
        leases.clear();
        generation++;
      }
      if (controllers > 0 && count === 0) {
        if (remoteInkActive) {
          remoteInkActive = false;
          annotations.apply({ type: 'off' });
        }
      }
      controllers = count;
      if (changed) void renew();
      if (healthy)
        report(
          controllers
            ? `${controllers} remote${controllers === 1 ? '' : 's'} connected`
            : 'Ready to connect',
        );
    });
    connection.addEventListener('command', (e) => {
      if (pair !== next) return;
      const { command, nonce, lease } = JSON.parse((e as MessageEvent).data);
      if (!validRemoteId(nonce) || !validRemoteCommand(command, deck.size)) return;
      let result = completed.get(nonce);
      if (!result) {
        let accepted = (leases.get(lease) ?? 0) > performance.now();
        if (accepted && command.action === 'annotate') {
          accepted = command.scene === deck.position.scene && !options.video?.snapshot();
          if (accepted) {
            remoteInkActive = true;
            if (!annotations.apply(command.input, nonce)) {
              remember(nonce);
              publishInk({ revision: inkRevision, ack: nonce });
            }
          }
        } else if (accepted && command.action === 'video') {
          accepted =
            command.scene === deck.position.scene && (options.video?.apply(command.input) ?? false);
        } else if (accepted && command.action === 'curtain') {
          accepted = options.curtain?.apply(command.visible) ?? false;
        } else if (accepted && command.action === 'goTo') {
          accepted = command.scene < deck.catalog.length;
          if (accepted) void deck.goTo(command.scene);
        } else if (
          accepted &&
          command.action !== 'annotate' &&
          command.action !== 'goTo' &&
          command.action !== 'curtain' &&
          command.action !== 'video'
        )
          deck[command.action]();
        result = {
          at: performance.now(),
          accepted,
          ...(accepted && command.action === 'annotate' ? { inkRevision } : {}),
        };
        completed.set(nonce, result);
        for (const [id, value] of completed)
          if (performance.now() - value.at > 30000) completed.delete(id);
      }
      void post(
        'ack',
        { nonce, accepted: result.accepted, inkRevision: result.inkRevision },
        next.id,
        next.host,
        {
          timeout: 4000,
        },
      ).catch(() => {
        if (pair === next) suspend();
      });
    });
    connection.addEventListener('error', () => {
      if (pair !== next) return;
      if (connection.readyState === RemoteEventStream.CLOSED) end(true);
      else suspend();
    });
    connection.addEventListener('closed', () => {
      if (pair === next) end();
    });
    renewal = setInterval(() => void renew(), REMOTE_RENEW_MS);
  };
  dialog.querySelector<HTMLButtonElement>('[data-remote-copy]')!.onclick = async () => {
    if (!link.value) return;
    try {
      await navigator.clipboard.writeText(link.value);
      report('Link copied');
    } catch {
      link.focus();
      link.select();
      report('Copy the selected link');
    }
  };
  dialog.querySelector<HTMLButtonElement>('[data-remote-end]')!.onclick = () => end();
  return {
    refreshState() {
      stateRevision++;
      stateDirty = true;
      void publish();
    },
    annotation(action: AnnotationAction, nonce?: string) {
      if (!nonce && action.type !== 'scene') remoteInkActive = false;
      inkRevision++;
      remember(nonce);
      publishInk({ revision: inkRevision, action, ack: nonce });
    },
    localControl() {
      if (!pair) return;
      if (!healthy) return end(true);
      // Reject already-queued phone input without interrupting local navigation.
      if (remoteInkActive) {
        remoteInkActive = false;
        annotations.apply({ type: 'off' });
      }
      leases.clear();
      generation++;
      void renew();
    },
    takeOver: () => end(true),
    async open() {
      if (disposed) return;
      if (!dialog.open) dialog.showModal();
      if (pair) return;
      if (!creating)
        creating = create()
          .catch((e) => report((e as Error).message))
          .finally(() => {
            creating = undefined;
          });
      await creating;
    },
    destroy() {
      disposed = true;
      stopProgress();
      end();
      dialog.remove();
    },
  };
}
