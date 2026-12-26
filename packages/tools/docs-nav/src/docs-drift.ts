import type { Result } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { ScriptIoError } from '@better-effect/tools-io/script-io-error';

export interface MovedPage {
  readonly from: string;
  readonly to: string;
}

export interface DocsDrift {
  readonly added: readonly string[];
  readonly removed: readonly string[];
  readonly moved: readonly MovedPage[];
}

export type ReadGithub = (
  origin: string,
  path: string,
  token: string,
) => Promise<Result<unknown, ScriptIoError>>;

export const DRIFT_USAGE = 'docs-drift --site <folder> --pages <folder in the docs repository>';
export const TOKEN_MESSAGE =
  'GITHUB_TOKEN is not set: run GITHUB_TOKEN="$(gh auth token)" pnpm nx run tools-docs-nav:drift';
export const EXIT_REPORT = 0;

export const driftOf: (pinned: readonly string[], current: readonly string[]) => DocsDrift =
  notImplemented;

export const main: (
  args: readonly string[],
  cwd: string,
  token: string | undefined,
  readGithub: ReadGithub,
) => Promise<number> = notImplemented;
