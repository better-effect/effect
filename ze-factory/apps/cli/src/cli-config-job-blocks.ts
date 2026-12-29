import { notImplemented } from '@better-effect/kernel';
import type { JobPlugin } from '@better-effect/zf-job-contract';
import type { DirectorConfig } from '@better-effect/zf-model';

export const RIGHT_PATTERN = Object.freeze(/^[a-z][a-z0-9-]{0,39}$/u);

export const jobRightsIn: (root: unknown, problems: string[]) => Pick<DirectorConfig, 'jobRights'> =
  notImplemented;

export const jobOptionsIn: (
  root: unknown,
  problems: string[],
  plugins?: readonly JobPlugin[],
) => Pick<DirectorConfig, 'jobOptions'> = notImplemented;
