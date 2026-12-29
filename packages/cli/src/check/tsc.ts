import { notImplemented } from '@better-effect/kernel';
import { devNull } from 'node:os';
import type { ExecResult } from '../ports.ts';
import type { CheckFinding } from '../types.ts';
import type { CheckLane } from './lanes.ts';

export const TSC_RULE_PREFIX = 'tsc/';

export const TSC_FAILED_RULE = 'tsc/failed';

export const TSC_FLAGS: readonly string[] = Object.freeze([
  '--noEmit',
  '--pretty',
  'false',
  '--incremental',
  '--tsBuildInfoFile',
  devNull,
]);

export const TSC_OUTPUT_LIMIT = 64 * 1024 * 1024;

export const TSC_OUTPUT_MESSAGE = 'exec.run gave no text for the output of tsc';

export interface TscRun {
  readonly config: string;
  readonly result: ExecResult;
}

export const tscLane: CheckLane = Object.freeze({
  id: 'tsc',
  run: notImplemented,
});

export const tscFindings: (cwd: string, runs: readonly TscRun[]) => readonly CheckFinding[] =
  notImplemented;
