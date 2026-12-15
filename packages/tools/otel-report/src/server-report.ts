import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ServerTelemetry } from './server.ts';

export const serverReport: (directory: string, since: number) => Op<ServerTelemetry | undefined> =
  notImplemented;

export const serverRow: (
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  now: number,
) => Op<string | undefined> = notImplemented;
