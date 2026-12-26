import type { OpResult } from '@better-effect/kernel';
import type {
  Answer,
  CheckFailed,
  DirectorConfig,
  JobName,
  Knowledge,
  UsageError,
} from '@better-effect/zf-model';

export interface LeftOutJob {
  readonly job: JobName;
  readonly reason: string;
}

export interface JobsPlan {
  readonly jobs: readonly JobName[];
  readonly leftOut: readonly LeftOutJob[];
}

export interface ReloadPort {
  readonly configPath: string;
  readonly configOf: (text: string) => OpResult<DirectorConfig, UsageError>;
  readonly answerOf: (text: string) => OpResult<Answer, CheckFailed>;
  readonly jobsOf: (answer: Answer, config: DirectorConfig) => JobsPlan;
}

export interface ReloadedRules {
  readonly config: DirectorConfig;
  readonly knowledge: Knowledge;
  readonly keys: readonly string[];
}

export type RulesRead =
  | { readonly kind: 'ready'; readonly rules: ReloadedRules }
  | { readonly kind: 'refused'; readonly problems: readonly string[] }
  | { readonly kind: 'restart'; readonly keys: readonly string[] };

export interface ReadyRules {
  readonly inPlace: boolean;
  readonly sha: string;
  readonly paths: readonly string[];
  readonly rules: ReloadedRules;
}

export interface TeamMemory {
  seen: string | undefined;
  checkedAt: number | undefined;
  next: Answer | undefined;
  readonly changing: Set<string>;
}

export interface ReloadMemory {
  read: { readonly sha: string; readonly at: number } | undefined;
  refused: string | undefined;
  restartFor: string | undefined;
  ready: ReadyRules | undefined;
  since: number | undefined;
  readonly team: TeamMemory;
}

export function newReloadMemory(): ReloadMemory {
  return {
    read: undefined,
    refused: undefined,
    restartFor: undefined,
    ready: undefined,
    since: undefined,
    team: { seen: undefined, checkedAt: undefined, next: undefined, changing: new Set() },
  };
}
