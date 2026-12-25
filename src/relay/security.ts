import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const REMOTE_SESSION_MS = 12 * 60 * 60 * 1000;
export type RemoteRole = 'host' | 'control';
export type RemoteCredentials = { hostHash: string; controlHash: string };

export const createRemoteSecret = () => randomBytes(24).toString('base64url');
export const remoteHash = (value: string) => createHash('sha256').update(value).digest('hex');
export const bearerCredential = (header: string | null | undefined) =>
  /^Bearer ([\w-]{32})$/.exec(header ?? '')?.[1] ?? '';

/** Store only hashes. Both comparisons use fixed-size digests. */
export function remoteRole(credential: string, stored: RemoteCredentials): RemoteRole | undefined {
  if (!/^[\w-]{32}$/.test(credential)) return;
  const digest = Buffer.from(remoteHash(credential), 'hex');
  const host = timingSafeEqual(digest, Buffer.from(stored.hostHash, 'hex'));
  const control = timingSafeEqual(digest, Buffer.from(stored.controlHash, 'hex'));
  return host ? 'host' : control ? 'control' : undefined;
}
