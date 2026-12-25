import { navigationAction } from '../../core/navigation.js';
import { createRemoteDrawing } from './drawing.js';
import { createVideoControls } from '../video/controls.js';
import {
  REMOTE_LEASE_MS,
  validRemoteId,
  validRemoteCommand,
  validRemoteState,
  type RemoteCommand,
  type RemoteState,
} from './protocol.js';
import {
  createRemoteCommandQueue,
  remoteId,
  RemoteHttpError,
  remotePost as post,
} from './transport.js';
import { RemoteEventStream } from './events.js';
export { installRemoteHost } from './host.js';
import './remote.css';

/** Navigation stays light; the slide preview mounts only when drawing opens. */
export function showRemote(mount: HTMLElement, title: string) {
  document.body.classList.add('presentation-remote');
  document.title = `${title} — Remote`;
  mount.innerHTML = /* HTML */ `
    <main class="remote-control">
      <div class="remote-content">
        <header>
          <p class="remote-eyebrow">Remote control</p>
          <p data-remote-status role="status">Connecting…</p>
        </header>
        <section class="remote-current">
          <div data-remote-position>
            <span data-remote-slide></span>
            <span data-remote-beat></span>
          </div>
          <h1>Waiting for the deck</h1>
        </section>
        <nav class="remote-secondary" aria-label="Slide controls">
          <button data-remote-action="prevScene" disabled>Previous slide</button>
          <button data-remote-action="nextScene" disabled>Next slide</button>
        </nav>
        <button class="remote-curtain" data-remote-curtain disabled>Black screen</button>
        <section class="remote-video" hidden aria-label="Video controls">
          <div data-remote-video-controls></div>
        </section>
        <div class="remote-drawing-mount"></div>
        <details class="remote-notes">
          <summary>
            Speaker notes
            <span aria-hidden="true">＋</span>
          </summary>
          <p></p>
        </details>
        <label class="remote-jump">
          Jump to slide
          <select disabled>
            <option>Select a slide</option>
          </select>
        </label>
      </div>
      <nav class="remote-navigation" aria-label="Beat controls">
        <button data-remote-action="prev" disabled>Previous beat</button>
        <button class="remote-next" data-remote-action="next" disabled>Next beat</button>
      </nav>
    </main>
  `;
  const status = mount.querySelector<HTMLElement>('[data-remote-status]')!;
  const slidePosition = mount.querySelector<HTMLElement>('[data-remote-slide]')!;
  const beatPosition = mount.querySelector<HTMLElement>('[data-remote-beat]')!;
  const heading = mount.querySelector('h1')!;
  const notes = mount.querySelector('.remote-notes p')!;
  const select = mount.querySelector<HTMLSelectElement>('.remote-jump select')!;
  const buttons = [...mount.querySelectorAll<HTMLButtonElement>('[data-remote-action]')];
  const curtain = mount.querySelector<HTMLButtonElement>('[data-remote-curtain]')!;
  const credentials = /^#r=([\w-]+)\.([\w-]+)$/.exec(location.hash);
  let connected = false,
    state: RemoteState | undefined,
    catalog = '',
    sequence = 0;
  const client = remoteId();
  const enable = () => {
    for (const b of buttons) b.disabled = !connected || !state;
    select.disabled = !connected || !state;
    curtain.disabled = !connected || !state;
    curtain.textContent = state?.curtained ? 'Restore screen' : 'Black screen';
    curtain.setAttribute('aria-pressed', String(state?.curtained === true));
    videoControls?.render(state?.video, connected);
  };
  if (!credentials) {
    status.textContent = 'Press R in the audience deck and open its private link here.';
    return;
  }
  const [, id, token] = credentials;
  let events: RemoteEventStream | undefined,
    lease: string | undefined,
    leaseExpires = 0,
    connectAt = 0,
    controlEpoch = -1,
    attempt = 0,
    retryDelay = 500;
  let hostPresent = false,
    receivedState = false,
    ended = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const nonce = () => `${client}-${++sequence}`;
  const setConnected = (next: boolean) => {
    if (connected && !next) queue.reset();
    connected = next;
    drawing.connected(next);
    enable();
  };
  const refresh = () => {
    const ready = hostPresent && receivedState && !!lease && performance.now() < leaseExpires;
    setConnected(ready);
    if (ready) {
      retryDelay = 500;
      status.textContent = 'Connected';
    }
  };
  const reconnect = (message: string) => {
    if (ended) return;
    attempt++;
    lease = undefined;
    hostPresent = receivedState = false;
    queue.reset();
    setConnected(false);
    events?.close();
    events = undefined;
    status.textContent = message;
    if (!retry)
      retry = setTimeout(() => {
        retry = undefined;
        void connect();
      }, retryDelay);
    retryDelay = Math.min(8000, retryDelay * 2);
  };
  const queue = createRemoteCommandQueue({
    async send(command, commandNonce, commandLease, signal) {
      if (command.action !== 'annotate') status.textContent = 'Waiting for audience…';
      const receipt = await post(
        'command',
        { nonce: commandNonce, lease: commandLease, command },
        id,
        token,
        { signal },
      );
      if (receipt.nonce !== commandNonce || receipt.accepted !== true) return false;
      if (command.action === 'annotate') {
        if (!Number.isSafeInteger(receipt.inkRevision) || receipt.inkRevision < 0) return false;
        drawing.acknowledge(commandNonce, receipt.inkRevision);
      }
      if (command.action !== 'annotate') refresh();
      return true;
    },
    failed: () =>
      reconnect('Command not confirmed. Check the audience screen; local controls still work.'),
  });
  const send = (command: RemoteCommand, commandNonce = nonce()): Promise<boolean> =>
    connected && lease ? queue.push(command, commandNonce, lease) : Promise.resolve(false);
  curtain.onclick = () => {
    if (state) void send({ action: 'curtain', visible: !state.curtained });
  };
  const videoControls = createVideoControls(
    mount.querySelector<HTMLElement>('[data-remote-video-controls]')!,
    (input) => state && send({ action: 'video', scene: state.scene, input }),
  );
  const drawing = createRemoteDrawing(mount.querySelector<HTMLElement>('.remote-drawing-mount')!, {
    nonce,
    send,
    resync: () => reconnect('Synchronizing drawing with the audience…'),
  });
  const connect = async () => {
    if (ended) return;
    if (!navigator.onLine) {
      status.textContent = 'Offline. Use local controls.';
      return;
    }
    const turn = ++attempt;
    connectAt = performance.now();
    try {
      await post('status', {}, id, token);
    } catch (error) {
      if (turn !== attempt || ended) return;
      if (error instanceof RemoteHttpError && error.status === 403) {
        ended = true;
        queue.reset();
        setConnected(false);
        clearInterval(watchdog);
        status.textContent = 'Session ended. Press R in the deck to create a new link.';
      } else reconnect('Reconnecting… Local controls remain available.');
      return;
    }
    if (turn !== attempt || ended) return;
    const source = new RemoteEventStream(id, token);
    events = source;
    source.addEventListener('state', (e) => {
      if (events !== source) return;
      const value: unknown = JSON.parse((e as MessageEvent).data);
      if (!validRemoteState(value) || (state && value.revision < state.revision)) return;
      receivedState = true;
      state = value;
      mount.querySelector<HTMLElement>('.remote-video')!.hidden = !value.video;
      heading.textContent = value.title;
      slidePosition.textContent = `Slide ${value.scene + 1} / ${value.catalog.length}`;
      beatPosition.textContent = `Beat ${value.step + 1} / ${value.catalog[value.scene].steps}`;
      notes.textContent = value.notes || 'No notes for this beat.';
      const nextCatalog = JSON.stringify(value.catalog);
      if (catalog !== nextCatalog) {
        catalog = nextCatalog;
        select.replaceChildren(
          ...value.catalog.map((scene, i) => new Option(`${i + 1}. ${scene.title}`, String(i))),
        );
      }
      select.value = String(value.scene);
      drawing.update(value);
      refresh();
    });
    source.addEventListener('ink', (e) => {
      if (events === source) drawing.receive(JSON.parse((e as MessageEvent).data));
    });
    source.addEventListener('lease', (e) => {
      if (events !== source) return;
      const value = JSON.parse((e as MessageEvent).data);
      if (
        !validRemoteId(value.lease) ||
        !Number.isFinite(value.validForMs) ||
        !Number.isSafeInteger(value.epoch) ||
        value.epoch < controlEpoch
      )
        return;
      controlEpoch = value.epoch;
      lease = value.lease;
      leaseExpires = performance.now() + Math.min(REMOTE_LEASE_MS, value.validForMs) - 1000;
      refresh();
    });
    source.addEventListener('presence', (e) => {
      if (events !== source) return;
      const presence = JSON.parse((e as MessageEvent).data);
      if (Number.isSafeInteger(presence.controlEpoch) && presence.controlEpoch > controlEpoch) {
        controlEpoch = presence.controlEpoch;
        lease = undefined;
      }
      hostPresent = presence.host === true;
      if (!hostPresent) {
        lease = undefined;
        status.textContent = 'Audience disconnected. Use local controls.';
      }
      refresh();
    });
    source.addEventListener('error', () => {
      if (events === source) reconnect('Reconnecting… Local controls remain available.');
    });
    source.addEventListener('closed', () => {
      if (events !== source) return;
      ended = true;
      lease = undefined;
      queue.reset();
      setConnected(false);
      source.close();
      clearTimeout(retry);
      clearInterval(watchdog);
      status.textContent = 'Session ended';
    });
  };
  const watchdog = setInterval(() => {
    if (!navigator.onLine) return;
    if (
      (connected && performance.now() >= leaseExpires) ||
      (!connected && !retry && performance.now() - connectAt > 10000)
    )
      reconnect('Connection is too slow. Use local controls while reconnecting.');
  }, 1000);
  const offline = () => {
    if (ended) return;
    attempt++;
    clearTimeout(retry);
    retry = undefined;
    lease = undefined;
    hostPresent = receivedState = false;
    queue.reset();
    setConnected(false);
    events?.close();
    events = undefined;
    status.textContent = 'Offline. Use local controls.';
  };
  const online = () => {
    retryDelay = 500;
    reconnect('Reconnecting…');
  };
  addEventListener('offline', offline);
  addEventListener('online', online);
  void connect();
  for (const button of buttons)
    button.onclick = () => {
      const c = { action: button.dataset.remoteAction };
      if (validRemoteCommand(c)) void send(c);
    };
  select.onchange = () => {
    void send({ action: 'goTo', scene: Number(select.value) });
  };
  const keys = (event: KeyboardEvent) => {
    if (
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.repeat ||
      (event.target as Element)?.closest?.('button,select,input,textarea')
    )
      return;
    if (drawing.shortcut(event)) {
      event.preventDefault();
      return;
    }
    if (event.key === '.' && state) {
      event.preventDefault();
      void send({ action: 'curtain', visible: !state.curtained });
      return;
    }
    const action = navigationAction(event);
    if (action) {
      event.preventDefault();
      void send({ action });
    }
  };
  addEventListener('keydown', keys);
  addEventListener(
    'pagehide',
    () => {
      ended = true;
      connected = false;
      queue.reset();
      clearTimeout(retry);
      clearInterval(watchdog);
      events?.close();
      removeEventListener('offline', offline);
      removeEventListener('online', online);
      drawing.destroy();
      videoControls.destroy();
      removeEventListener('keydown', keys);
    },
    { once: true },
  );
}
