import { notImplemented } from '@better-effect/kernel';
import type { DirectorConfig } from '@better-effect/zf-model';

type SectionKey =
  | 'cleanup'
  | 'detachedJobs'
  | 'earlyGates'
  | 'gateJudge'
  | 'jobs'
  | 'prLines'
  | 'stageViews';

export const readSection: <Key extends SectionKey>(
  root: unknown,
  key: Key,
  problems: string[],
) => Pick<DirectorConfig, Key> = notImplemented;
