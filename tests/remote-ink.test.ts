import { describe, expect, it } from 'vitest';
import { createRemoteInkReplica } from '../src/presentation/remote/ink.js';
import {
  applyAnnotation,
  initialAnnotations,
  type AnnotationAction,
} from '../src/presentation/annotationState.js';
import { DEFAULT_STAGE_SIZE } from '../src/core/size.js';
import { REMOTE_INK_PENDING_LIMIT } from '../src/presentation/remote/protocol.js';

const tool: AnnotationAction = { type: 'tool', tool: 'pen' };
const down: AnnotationAction = {
  type: 'pointer',
  scene: 0,
  phase: 'down',
  points: [{ x: 10, y: 20 }],
};
function setup() {
  const state = initialAnnotations();
  applyAnnotation(state, { type: 'scene', scene: 0 });
  const replica = createRemoteInkReplica();
  replica.receive({ revision: 0, state }, DEFAULT_STAGE_SIZE);
  return { state, replica };
}
describe('remote ink reconciliation', () => {
  it('does not reapply a confirmed tool or stroke after a coalesced snapshot', () => {
    const { state, replica } = setup();
    replica.enqueue('tool', { scene: 0, input: tool });
    replica.enqueue('down', { scene: 0, input: down });
    replica.acknowledge('tool', 1);
    replica.acknowledge('down', 2);
    expect(replica.project().strokes).toHaveLength(1);
    applyAnnotation(state, tool);
    applyAnnotation(state, down);
    // Deliberately omit the recent-nonce list: the receipts prove coverage.
    replica.receive({ revision: 2, state }, DEFAULT_STAGE_SIZE);
    expect(replica.pendingCount).toBe(0);
    expect(replica.project()).toEqual(state);
  });
  it('handles snapshots and receipts arriving in either order', () => {
    const { state, replica } = setup();
    replica.enqueue('tool', { scene: 0, input: tool });
    applyAnnotation(state, tool);
    replica.receive({ revision: 1, state, acks: ['tool'] }, DEFAULT_STAGE_SIZE);
    replica.acknowledge('tool', 1);
    expect(replica.project().mode).toBe('pen');
    expect(replica.pendingCount).toBe(0);
    expect(replica.receive({ revision: 0, state: initialAnnotations() }, DEFAULT_STAGE_SIZE)).toBe(
      'applied',
    );
    expect(replica.state).toEqual(state);
  });
  it('requests resynchronization on a revision gap and bounds speculative input', () => {
    const { replica } = setup();
    replica.enqueue('tool', { scene: 0, input: tool });
    expect(replica.receive({ revision: 2, action: down, ack: 'tool' }, DEFAULT_STAGE_SIZE)).toBe(
      'gap',
    );
    expect(replica.pendingCount).toBe(1);
    for (let i = 1; i < REMOTE_INK_PENDING_LIMIT; i++)
      expect(replica.enqueue(`move-${i}`, { scene: 0, input: down })).toBe(true);
    expect(replica.enqueue('overflow', { scene: 0, input: down })).toBe(false);
    replica.discardPending(1);
    expect(replica.pendingCount).toBe(0);
  });
});
