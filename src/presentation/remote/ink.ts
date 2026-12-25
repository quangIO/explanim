import { applyAnnotation, initialAnnotations, type AnnotationAction } from '../annotationState.js';
import type { StageSize } from '../../core/size.js';
import { REMOTE_INK_PENDING_LIMIT, validRemoteInk } from './protocol.js';

/** Reconcile optimistic pen input with independently delivered receipts and
 * authoritative ink. A snapshot may cover more actions than its nonce list. */
export function createRemoteInkReplica() {
  let authoritative = initialAnnotations(),
    revision = -1;
  const pending = new Map<string, { scene: number; input: AnnotationAction; confirmed?: number }>();
  const retire = () => {
    for (const [nonce, item] of pending)
      if (item.confirmed !== undefined && item.confirmed <= revision) pending.delete(nonce);
  };
  return {
    get state() {
      return authoritative;
    },
    get revision() {
      return revision;
    },
    get pendingCount() {
      return pending.size;
    },
    enqueue(nonce: string, item: { scene: number; input: AnnotationAction }) {
      if (pending.size >= REMOTE_INK_PENDING_LIMIT || pending.has(nonce)) return false;
      pending.set(nonce, item);
      return true;
    },
    forget(nonce: string) {
      pending.delete(nonce);
    },
    discardPending(scene?: number) {
      for (const [nonce, item] of pending)
        if (scene === undefined || item.scene !== scene) pending.delete(nonce);
    },
    acknowledge(nonce: string, at: number) {
      const item = pending.get(nonce);
      if (item) item.confirmed = at;
      retire();
    },
    project() {
      const projected = structuredClone(authoritative);
      for (const { scene, input } of pending.values())
        if (scene === projected.scene) applyAnnotation(projected, input);
      return projected;
    },
    receive(value: unknown, size: StageSize): 'applied' | 'invalid' | 'gap' {
      if (!validRemoteInk(value, size)) return 'invalid';
      if ('state' in value && value.state && value.revision >= revision) {
        authoritative = structuredClone(value.state);
        revision = value.revision;
      } else if ('action' in value && value.action && value.revision === revision + 1) {
        applyAnnotation(authoritative, value.action);
        revision = value.revision;
      } else if (value.revision > revision) return 'gap';
      if (value.ack) pending.delete(value.ack);
      for (const ack of value.acks ?? []) pending.delete(ack);
      retire();
      return 'applied';
    },
  };
}
