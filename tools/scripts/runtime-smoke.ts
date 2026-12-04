/* eslint-disable @typescript-eslint/no-unused-vars -- RED stub: GREEN uses every parameter */
import { argv } from 'node:process';

export const SMOKE_TIMEOUT_MS = 60_000;

export const STAGE_PREFIX = 'runtime-smoke-';

export const OP_PACKAGE = '@better-effect/core';

export const PROBE_FILE = 'runtime-smoke-probe.ts';

export const PROBE_DONE = 'runtime-smoke-probe: done';

export type RuntimeName = 'bun' | 'deno';

export interface Runtime {
  readonly command: string;
  readonly args: readonly string[];
  readonly blocking: boolean;
}

export const RUNTIMES: Readonly<Record<RuntimeName, Runtime>> = {
  bun: { command: 'bun', args: [], blocking: true },
  deno: { command: 'deno', args: [], blocking: false },
};

export interface Entry {
  readonly name: string;
  readonly subpath: string;
  readonly file: string;
}

export interface SmokeOptions {
  readonly timeoutMs?: number;
  readonly githubActions?: boolean;
  readonly stageRoot?: string;
}

export interface SmokeReport {
  readonly lines: readonly string[];
  readonly exitCode: number;
}

export function smokeEntries(_root: string): readonly Entry[] {
  throw new Error('not implemented');
}

export function smokeRuntime(
  _name: string,
  _runtime: Runtime,
  _root: string,
  _options?: SmokeOptions,
): SmokeReport {
  throw new Error('not implemented');
}

if (argv[1] === import.meta.filename) {
  smokeEntries(process.cwd());
}
