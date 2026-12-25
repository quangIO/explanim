import type { NavigationAction } from '../../core/navigation.js';
import {
  validVideoAction,
  validVideoState,
  videoActionKey,
  type VideoAction,
  type VideoState,
} from '../video/state.js';
import { DEFAULT_STAGE_SIZE, type StageSize } from '../../core/size.js';
import {
  isAnnotationAction,
  isAnnotationState,
  type AnnotationAction,
  type AnnotationState,
} from '../annotationState.js';

export const REMOTE_PATH = '/__explanim/remote';
export const REMOTE_LEASE_MS = 6000;
export const REMOTE_RENEW_MS = 2000;
export const REMOTE_REQUEST_MS = 8500;
export const REMOTE_ACK_MS = 7000;
export const REMOTE_QUEUE_MS = 2500;
export const REMOTE_QUEUE_LIMIT = 32;
export const REMOTE_INK_PENDING_LIMIT = 128;
export const REMOTE_RECEIPT_LIMIT = 2048;
export const REMOTE_BODY_LIMIT = 64 * 1024;
export const REMOTE_INK_BODY_LIMIT = 8 * 1024 * 1024;
export const REMOTE_CONNECTION_PULSE_MS = 2000;
export const REMOTE_CONNECTION_TIMEOUT_MS = 8000;
export const validRemoteId = (value: unknown): value is string =>
  typeof value === 'string' && /^[\w-]{1,100}$/.test(value);
export interface RemoteReceipt {
  nonce: string;
  accepted: boolean;
  inkRevision?: number;
}
export interface RemoteState {
  revision: number;
  scene: number;
  step: number;
  title: string;
  notes: string;
  size: StageSize;
  catalog: Array<{ title: string; steps: number }>;
  video?: VideoState;
  curtained?: boolean;
}
export type RemoteCommand =
  | { action: NavigationAction }
  | { action: 'goTo'; scene: number }
  | { action: 'video'; scene: number; input: VideoAction }
  | { action: 'curtain'; visible: boolean }
  | { action: 'annotate'; scene: number; input: AnnotationAction };
export interface RemoteInk {
  revision: number;
  state: AnnotationState;
  acks?: string[];
}
export type RemoteInkUpdate = { revision: number; ack?: string; acks?: string[] } & (
  | { state: AnnotationState }
  | { action: AnnotationAction }
  | { state?: never; action?: never }
);
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';
const integer = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) >= 0;
const text = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
export function validRemoteCommand(
  v: unknown,
  size: StageSize = DEFAULT_STAGE_SIZE,
): v is RemoteCommand {
  return (
    record(v) &&
    ((typeof v.action === 'string' &&
      ['next', 'prev', 'nextScene', 'prevScene'].includes(v.action)) ||
      (v.action === 'goTo' && integer(v.scene) && v.scene < 1000) ||
      (v.action === 'video' && integer(v.scene) && v.scene < 1000 && validVideoAction(v.input)) ||
      (v.action === 'curtain' && typeof v.visible === 'boolean') ||
      (v.action === 'annotate' &&
        integer(v.scene) &&
        isAnnotationAction(v.input, size) &&
        v.input.type !== 'scene' &&
        v.input.type !== 'help' &&
        (v.input.type !== 'pointer' || v.input.scene === v.scene)))
  );
}
/** Semantic identity ignores object property order and unrelated fields. */
export function remoteCommandKey(command: RemoteCommand): string {
  if (command.action === 'curtain') return JSON.stringify(['curtain', command.visible]);
  if (command.action === 'goTo') return JSON.stringify([command.action, command.scene]);
  if (command.action === 'video')
    return JSON.stringify(['video', command.scene, videoActionKey(command.input)]);
  if (command.action !== 'annotate') return command.action;
  const input = command.input;
  const detail =
    input.type === 'pointer'
      ? [input.scene, input.phase, input.points.map((p) => [p.x, p.y])]
      : input.type === 'tool'
        ? input.tool
        : input.type === 'color'
          ? input.color
          : null;
  return JSON.stringify([command.action, command.scene, input.type, detail]);
}
export function validRemoteState(v: unknown): v is RemoteState {
  if (
    !record(v) ||
    !integer(v.revision) ||
    !integer(v.scene) ||
    !integer(v.step) ||
    !text(v.title, 512) ||
    !text(v.notes, 8192) ||
    !record(v.size) ||
    !integer(v.size.width) ||
    !integer(v.size.height) ||
    v.size.width < 1 ||
    v.size.height < 1 ||
    v.size.width > 16384 ||
    v.size.height > 16384 ||
    (v.video !== undefined && !validVideoState(v.video)) ||
    (v.curtained !== undefined && typeof v.curtained !== 'boolean')
  )
    return false;
  const c = v.catalog;
  return (
    Array.isArray(c) &&
    c.length > 0 &&
    c.length <= 1000 &&
    c.every(
      (s) => record(s) && text(s.title, 512) && integer(s.steps) && s.steps > 0 && s.steps <= 1000,
    ) &&
    v.scene < c.length &&
    v.step < c[v.scene].steps
  );
}
export function validRemoteInk(v: unknown, size: StageSize): v is RemoteInkUpdate {
  return (
    record(v) &&
    integer(v.revision) &&
    (v.ack === undefined || (text(v.ack, 100) && /^[\w-]+$/.test(v.ack))) &&
    (v.acks === undefined ||
      (Array.isArray(v.acks) &&
        v.acks.length <= REMOTE_RECEIPT_LIMIT &&
        v.acks.every((a) => text(a, 100) && /^[\w-]+$/.test(a)))) &&
    ('state' in v
      ? isAnnotationState(v.state, size)
      : 'action' in v
        ? isAnnotationAction(v.action, size)
        : typeof v.ack === 'string')
  );
}
