import { herdrHost } from '@better-effect/zf-session-host-herdr';
import type { SessionHostPlugin } from '@better-effect/zf-session-host-contract';

export const SESSION_HOSTS = Object.freeze({ herdr: herdrHost });

export const DEFAULT_SESSION_HOST: SessionHostPlugin = SESSION_HOSTS.herdr;

export type SessionHostID = keyof typeof SESSION_HOSTS;

export function sessionHostList(): readonly SessionHostPlugin[] {
  return Object.values(SESSION_HOSTS);
}
