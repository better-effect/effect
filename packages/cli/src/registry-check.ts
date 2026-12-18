import type { Op } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';

export const PERMISSIVE_LICENCES: readonly string[] = Object.freeze([
  'MIT',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'ISC',
]);

export const REGISTRY_CHECK_DEFAULTS = Object.freeze({ maintainedWithin: 31_536_000_000 });

export interface RegistryClient {
  readonly packument: (name: string) => Promise<unknown>;
}

export type RegistryRule =
  | 'licence'
  | 'deprecated'
  | 'effect-dependency'
  | 'maintained'
  | 'registry';

export interface RegistryFinding {
  readonly name: string;
  readonly version: string | undefined;
  readonly rule: RegistryRule;
  readonly message: string;
}

export interface RegistryCheckOptions {
  readonly now: number;
  readonly maintainedWithin?: number;
  readonly additions?: Readonly<Record<string, string>>;
}

export const checkAddList: (
  client: RegistryClient,
  options: RegistryCheckOptions,
) => Op<readonly RegistryFinding[]> = notImplemented;
