import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { CreateProgram } from './airlocks/compile-specs.ts';
import { setupOf } from './setups.ts';
import type { CompilerSetup } from './setups.ts';

export interface GateParts {
  readonly setupOf: (fileName: string) => CompilerSetup;
  readonly createProgram: CreateProgram;
}

export const GATE_PARTS: GateParts = Object.freeze({
  setupOf,
  createProgram: notImplemented,
});

export const EXIT_OK = 0;

export const EXIT_DIAGNOSTICS = 1;

export const EXIT_ENVIRONMENT = 2;

export const main: (args: readonly string[], root: string, parts?: GateParts) => Op<number> =
  notImplemented;
