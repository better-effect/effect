/* eslint-disable @typescript-eslint/no-unused-vars -- stub: signatures only until GREEN */
import type { Ports } from './ports.ts';
import type { ProjectInfo } from './types.ts';

/** Lockfile names preflight accepts as proof of a reproducible install. */
export const LOCKFILE_NAMES: readonly string[] = [
  'pnpm-lock.yaml',
  'package-lock.json',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
];

/** Inputs of the preflight that tests and flags override. */
export interface PreflightOptions {
  /** Record a Node/engines mismatch instead of refusing (`--allow-node-mismatch`). */
  readonly allowNodeMismatch?: boolean;
  /** The running Node version (`process.version` when absent). */
  readonly nodeVersion?: string;
}

/** What the preflight found; `exitCode` is 6 (NOT_REPRODUCIBLE) when `ok` is false. */
export interface PreflightResult {
  readonly ok: boolean;
  /** One plain sentence per refusal reason; empty when `ok`. */
  readonly problems: readonly string[];
  /** Git SHA of HEAD (empty when the tree could not be read). */
  readonly gitSha: string;
  /** Running Node version and the `engines.node` range of the project (`undefined` when none). */
  readonly node: {
    readonly version: string;
    readonly engines: string | undefined;
    /** True when the version does not satisfy the range. */
    readonly mismatch: boolean;
    /** True when the mismatch was accepted through `allowNodeMismatch`. */
    readonly allowed: boolean;
  };
  readonly exitCode: 0 | 6;
}

/** Checks the git tree is clean, a lockfile exists and the running Node satisfies `engines.node`; nothing is written. */
export function preflight(
  _project: ProjectInfo,
  _ports: Ports,
  _options?: PreflightOptions,
): Promise<PreflightResult> {
  return notImplemented();
}

function notImplemented(): never {
  throw new Error('not implemented');
}
