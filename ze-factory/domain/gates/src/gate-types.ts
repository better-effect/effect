import type { Op } from '@better-effect/kernel';
import type {
  Command,
  DeniedVariables,
  Environment,
  GateLanesConfig,
  GateReuseConfig,
  GateFinding,
  GateTimes,
  LintPartsConfig,
  PlanRunMode,
  RedCaseJudgeConfig,
  StateError,
  TrackerError,
} from '@better-effect/zf-model';
import type { CommitFacts, Exec, GateExecutor, GitPort, Log } from '@better-effect/zf-ports';
import type { GateName } from './gate-parse.ts';
import type { GatePassStore } from './gate-pass-memory.ts';
import type { GatePass, PassKey } from './gate-pass.ts';

export interface GateCommands {
  readonly redScope: Command;
  readonly cleanRoom: Command;
  readonly cacheFolder: string;
  readonly preflight: Command;
  readonly planBase: Command;
  readonly frozenPaths: readonly string[];
  readonly exactJudge?: boolean;
  readonly redCaseJudge?: RedCaseJudgeConfig | undefined;
  readonly closedFolders?: string;
  readonly publishPlanProof?: boolean;
  readonly redGreenTrial?: boolean;
  readonly planRunOnRecord?: PlanRunMode;
}
export interface EarlyPasses {
  readonly passOf: (key: PassKey, commit: CommitFacts) => Op<GatePass | undefined>;
}
export interface TrialTree {
  readonly make: (sha: string) => Op<string | undefined>;
  readonly drop: (sha: string) => Op<void>;
}
export interface GateDeps {
  readonly exec: Exec;
  readonly git: GitPort;
  readonly readText: (file: string) => Op<string | undefined, StateError>;
  readonly exists: (file: string) => Op<boolean>;
  readonly clearLog: (file: string) => Op<void, StateError>;
  readonly env: Environment;
  readonly denied: DeniedVariables;
  readonly passes: GatePassStore;
  readonly runner: string | undefined;
  readonly reuse?: GateReuseConfig;
  readonly lanes?: GateLanesConfig;
  readonly lintParts?: LintPartsConfig;
  readonly now: () => number;
  readonly log: Log;
  readonly mainSides?: (files: readonly string[]) => Op<void, StateError>;
  readonly remoteWaitsMs?: readonly number[];
  readonly remote?: {
    readonly executor: GateExecutor;
    readonly writeLog: (file: string, text: string) => Op<void, StateError>;
  };
  readonly times: (gate: string) => GateTimes;
  readonly early?: EarlyPasses;
  readonly trialTree?: TrialTree;
  readonly began?: (gate: GateName, key: PassKey | undefined) => void;
}
export interface GateInput {
  readonly state: 'red' | 'green';
  readonly slot: string;
  readonly issue: number;
  readonly frozenSha: string | undefined;
  readonly branch: string | undefined;
  readonly runID: string;
  readonly worktree: string;
  readonly mainClone: string;
  readonly runDir: string;
  readonly round: number;
  readonly expectedRedFailures: boolean;
  readonly testsAfterMain?: boolean;
  readonly redFlagUnset?: boolean;
  readonly disputeAccepted?: boolean;
  readonly localGates?: readonly string[];
  readonly repository: string;
  readonly pull:
    | { readonly number: number; readonly branch: string; readonly body: string }
    | undefined;
  readonly commands: GateCommands;
  readonly token: () => Op<string, TrackerError>;
  readonly stopped: () => boolean;
}
export type GateResult =
  | { readonly kind: 'pass'; readonly head: string; readonly notes: readonly string[] }
  | { readonly kind: 'nothing-to-push' }
  | {
      readonly kind: 'follow-up';
      readonly gate: GateName;
      readonly findings: readonly GateFinding[];
      readonly tasks?: readonly string[];
    }
  | { readonly kind: 'failed'; readonly cause: string };
export type Step =
  | Exclude<GateResult, { readonly kind: 'pass' }>
  | { readonly kind: 'ok'; readonly notes?: readonly string[]; readonly unjudged?: true };
