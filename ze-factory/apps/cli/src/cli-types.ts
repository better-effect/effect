import type { Op, Result, SyncResult } from '@better-effect/kernel';
import type { ToolIoError } from '@better-effect/tools-io';
import type { OtelReportError } from '@better-effect/tools-otel-report';
import type { ReloadPort } from '@better-effect/zf-director';
import type { PriceTable, PricingError } from '@better-effect/zf-pricing';
import type {
  CheckFailed,
  Declined,
  DirectorRunning,
  StateError,
  UsageError,
  Answer,
  AnswerLine,
  Command,
  Environment,
  GitError,
  GitExtras,
  GhBudgetConfig,
  GithubConfig,
  StartPlan,
} from '@better-effect/zf-model';
import type { HarnessFactory, HarnessPlugin } from '@better-effect/zf-harness-contract';
import type { Exec, DirectorFiles, GitPort, Prompter, TrackerPort } from '@better-effect/zf-ports';
import type { AppCheck } from '@better-effect/zf-tracker-github';
import type { SessionHost, SessionHostProfile } from '@better-effect/zf-session-host-contract';

export interface PriceSource {
  readonly file: string;
  readonly read: () => SyncResult<PriceTable, PricingError>;
}
export interface SpanOut {
  readonly send: (bodies: readonly string[]) => Op<string, OtelReportError>;
  readonly save: (file: string, text: string) => SyncResult<void, ToolIoError>;
}
export interface SlotName {
  readonly slot: string;
}
export interface ContributeDeps {
  readonly env: Environment;
  readonly cwd: string;
  readonly host: string;
  readonly now: () => number;
  readonly restart: number;
  readonly wake?: (pid: number) => void;
  readonly exec: Exec;
  readonly prompter: Prompter;
  readonly files: DirectorFiles;
  readonly mainCloneOf: (cwd: string) => Op<string, GitError>;
  readonly userHome: string;
  readonly harnesses: readonly HarnessFactory[];
  readonly git: (mainClone: string, repository: string, extras?: GitExtras) => GitPort;
  readonly defaultBranch?: (repository: string) => Op<string | undefined>;
  readonly sessionHost: SessionHostProfile;
  readonly core: (command: Command) => SessionHost;
  readonly spans: SpanOut;
  readonly tracker: (
    repository: string,
    trustedLogins: readonly string[],
    budget?: GhBudgetConfig,
  ) => TrackerPort;
  readonly useLogin?: (github: GithubConfig | undefined) => void;
  readonly checkApp?: (repository: string) => Op<AppCheck | undefined>;
  readonly prices: PriceSource;
  readonly gatePrograms?: (program: string) => Op<boolean>;
  readonly slotsOf: (
    answer: Answer,
    vendorOf: (line: AnswerLine) => string | undefined,
  ) => Result<readonly SlotName[], CheckFailed>;
}
export type ContributeEnd =
  | { readonly kind: 'done'; readonly code: 0 | 1 | 75 }
  | {
      readonly kind: 'go';
      readonly plan: StartPlan;
      readonly harnesses: readonly HarnessPlugin[];
      readonly reload: ReloadPort;
    };
export type ContributeError = UsageError | CheckFailed | Declined | DirectorRunning | StateError;

export const DONE: ContributeEnd = Object.freeze({ kind: 'done', code: 0 });
