import { setStageSize } from '../../core/size.js';
import { createAnnotationSurface } from '../annotations.js';
import { annotationShortcut, type AnnotationAction } from '../annotationState.js';
import { createRemoteInkReplica } from './ink.js';
import { MESSAGE, presentationURL } from '../presenter.js';
import { type RemoteCommand, type RemoteState } from './protocol.js';

/** A lazy, coordinate-correct preview with optimistic ink over an authoritative
 * audience replica. Only pointer movement is batched; stroke boundaries and
 * toolbar actions keep their original order. */
export function createRemoteDrawing(
  mount: HTMLElement,
  transport: {
    nonce(): string;
    send(command: RemoteCommand, nonce: string): Promise<boolean>;
    resync(): void;
  },
) {
  const section = document.createElement('details');
  section.className = 'remote-drawing';
  section.innerHTML = /* HTML */ `
    <summary>
      Draw on slide
      <span aria-hidden="true">＋</span>
    </summary>
    <div class="remote-drawing-body">
      <div class="remote-drawing-frame"></div>
      <p class="remote-drawing-hint">Choose Pointer or Pen, then draw on the slide.</p>
      <div class="remote-drawing-tools"></div>
    </div>
  `;
  mount.append(section);
  const frame = section.querySelector<HTMLElement>('.remote-drawing-frame')!;
  const toolbar = section.querySelector<HTMLElement>('.remote-drawing-tools')!;
  const hint = section.querySelector<HTMLElement>('.remote-drawing-hint')!;
  let surface: ReturnType<typeof createAnnotationSurface> | undefined;
  let preview: HTMLIFrameElement | undefined;
  let state: RemoteState | undefined,
    connected = false;
  let localHelp = false;
  const replica = createRemoteInkReplica();
  let buffer:
    | { nonce: string; scene: number; input: Extract<AnnotationAction, { type: 'pointer' }> }
    | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const ready = () =>
    connected &&
    !!state &&
    !state.video &&
    replica.revision >= 0 &&
    replica.state.scene === state.scene;
  const render = () => {
    const projected = replica.project();
    projected.help = localHelp;
    surface?.replace(projected);
    section.dataset.ready = String(ready());
    section.dataset.pendingInk = String(replica.pendingCount);
    const video = !!state?.video;
    frame.hidden = toolbar.hidden = video;
    hint.textContent = video
      ? 'Use the audience screen to annotate the recording.'
      : 'Choose Pointer or Pen, then draw on the slide.';
  };
  const transmit = (nonce: string, item: { scene: number; input: AnnotationAction }) => {
    void transport.send({ action: 'annotate', ...item }, nonce).then((ok) => {
      if (!ok) {
        replica.forget(nonce);
        render();
      }
    });
  };
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    if (!buffer) return;
    const queued = buffer;
    buffer = undefined;
    transmit(queued.nonce, queued);
  };
  const input = (action: AnnotationAction) => {
    if (action.type === 'help') {
      localHelp = !localHelp;
      render();
      return;
    }
    if (!ready() || !surface || action.type === 'scene') return;
    if (action.type === 'off') localHelp = false;
    if (
      action.type === 'pointer' &&
      action.phase === 'move' &&
      buffer &&
      buffer.scene === state!.scene &&
      buffer.input.points.length + action.points.length <= 64
    ) {
      buffer.input.points.push(...action.points);
      surface.apply(action);
      return;
    }
    flush();
    const nonce = transport.nonce();
    const item = { scene: state!.scene, input: structuredClone(action) };
    if (!replica.enqueue(nonce, item)) {
      transport.resync();
      return;
    }
    surface.apply(action);
    if (item.input.type === 'pointer' && item.input.phase === 'move') {
      buffer = { nonce, scene: item.scene, input: item.input };
      timer = setTimeout(flush, 32);
    } else transmit(nonce, item);
  };
  const syncPreview = () => {
    if (preview && state)
      preview.contentWindow?.postMessage(
        { type: MESSAGE, command: 'preview', scene: state.scene, step: state.step },
        location.origin,
      );
  };
  const mountPreview = () => {
    if (!section.open || !state || state.video || surface) return;
    setStageSize(frame, state.size);
    preview = document.createElement('iframe');
    preview.title = 'Slide drawing preview';
    preview.tabIndex = -1;
    preview.src = presentationURL('preview', state);
    preview.onload = syncPreview;
    frame.append(preview);
    surface = createAnnotationSurface(frame, {
      size: state.size,
      toolbarMount: toolbar,
      onInput: input,
    });
    render();
  };
  section.addEventListener('toggle', () => {
    mountPreview();
    if (!section.open && ready() && surface?.state.mode !== 'off') input({ type: 'off' });
  });
  return {
    update(next: RemoteState) {
      if (state && (state.scene !== next.scene || !!state.video !== !!next.video)) {
        clearTimeout(timer);
        timer = undefined;
        buffer = undefined;
        replica.discardPending(next.scene);
      }
      state = next;
      mountPreview();
      syncPreview();
      render();
    },
    receive(value: unknown) {
      if (!state) return;
      const result = replica.receive(value, state.size);
      if (result === 'gap') {
        transport.resync();
        return;
      }
      if (result === 'invalid') return;
      render();
    },
    acknowledge(nonce: string, revision: number) {
      replica.acknowledge(nonce, revision);
      render();
    },
    connected(value: boolean) {
      connected = value;
      if (!value) {
        clearTimeout(timer);
        timer = undefined;
        buffer = undefined;
        replica.discardPending();
      }
      render();
    },
    shortcut(event: KeyboardEvent) {
      if (!section.open || !surface || !ready()) return false;
      const action = annotationShortcut(event, surface.state);
      if (!action) return false;
      input(action);
      return true;
    },
    destroy() {
      clearTimeout(timer);
      surface?.destroy();
      preview?.remove();
      section.remove();
      replica.discardPending();
    },
  };
}
