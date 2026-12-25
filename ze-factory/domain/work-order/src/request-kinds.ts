import type {
  ResultRequest,
  WorkOrder,
  StateError,
  WorktreeRecord,
  SerialLock,
} from '@better-effect/zf-model';
import type { InputFile, TransitionRowView } from './inputs.ts';
import type {
  Exec,
  GitPort,
  IssueTrackerPort,
  MergeQueuePort,
  PullRequestPort,
  RequestExecutor,
} from '@better-effect/zf-ports';
import type { MarkerText } from '@better-effect/zf-process-rules';
import type { RunFiles } from '@better-effect/zf-state';
import type { StopSignal } from '@better-effect/zf-worktrees';
import type { Claimed } from '@better-effect/zf-claims';
import type { OrderTuning } from './order-tuning.ts';
import type { FollowUpCause } from './follow-up-text.ts';
import type { Op } from '@better-effect/kernel';
import { namesOfRound, targetLogName } from './run-rules.ts';

export type InputRequest = ResultRequest;
export interface RequestContext extends OrderTuning {
  readonly tracker: IssueTrackerPort & PullRequestPort & MergeQueuePort;
  readonly git: GitPort;
  readonly exec: Exec;
  readonly files: RunFiles;
  readonly lock: SerialLock;
  readonly instance: string;
  readonly mainClone: string;
  readonly worktreesFolder: string;
  readonly nxCacheFolder: string;
  readonly builtFiles: readonly string[];
  readonly questionQueue: number;
  readonly markerTexts: readonly MarkerText[];
  readonly markerRows?: ReadonlyMap<string, string>;
  readonly rows: readonly TransitionRowView[];
  readonly signal: StopSignal;
  readonly making?: SerialLock;
  readonly requestExecutor?: RequestExecutor;
  readonly now: () => number;
  readonly privateDir?: string | undefined;
  readonly record: (patch: {
    readonly worktree?: WorktreeRecord;
    readonly rounds?: number;
    readonly progressMarks?: readonly string[];
    readonly inputRepeated?: boolean;
  }) => Op<void, StateError>;
}
export interface RequestRun {
  readonly order: WorkOrder;
  readonly rounds: number;
  readonly marks?: readonly string[];
  readonly repeated?: boolean;
  readonly pickPosted: boolean;
  readonly claimed: Claimed;
}
export type Answered =
  | {
      readonly kind: 'follow-up';
      readonly k: number;
      readonly path: string;
      readonly cause: FollowUpCause;
    }
  | {
      readonly kind: 'failed';
      readonly cause:
        | 'too-many-input-rounds'
        | 'input-repeated'
        | 'result-invalid'
        | 'run-folder-unwritable';
      readonly detail: string;
    }
  | { readonly kind: 'stopped' };
export interface Gathered {
  readonly files: readonly InputFile[];
  readonly failed: readonly { readonly asked: string; readonly file: string }[];
}
export interface Scratched {
  readonly info:
    | {
        readonly path: string;
        readonly base: string;
        readonly conflicts: readonly string[];
        readonly prepared: boolean;
        readonly sha?: string;
        readonly steps?: readonly string[];
      }
    | undefined;
  readonly failed: readonly string[];
  readonly stopped: boolean;
}

export const SEARCH_LIMIT = 20;
export const SCRATCH_NOTE = 'scratch-worktree.txt';
const JSON_INDENT = 2;

function patchWords(patch: string | undefined): string {
  return patch === undefined ? '' : ' with a patch';
}

export function askedOf(request: InputRequest): string {
  switch (request.kind) {
    case 'issue':
    case 'pr':
      return `${request.kind} ${String(request.number)}`;
    case 'search':
      return `search "${request.query}"`;
    case 'failed-log':
      return `failed-log ${String(request.run)}`;
    case 'scratch-worktree':
      return `scratch-worktree ${request.base}`;
    case 'run-tests':
      return `run-tests ${request.specs.join(' ')}${request.at === undefined ? '' : ` at ${request.at}`}${patchWords(request.patch)}`;
    case 'run-target':
      return `run-target ${request.project}:${request.target}${patchWords(request.patch)}`;
    default:
      return request satisfies never;
  }
}

export function requestFilesOf(
  request: InputRequest,
  round: number,
  ordinal = 1,
): readonly string[] {
  switch (request.kind) {
    case 'issue':
      return [
        `issue-${String(request.number)}.md`,
        `issue-${String(request.number)}-comments.json`,
      ];
    case 'pr': {
      const base = `pr-${String(request.number)}`;
      return [
        `${base}.json`,
        `${base}-comments.json`,
        `${base}-reviews.json`,
        `${base}-review-comments.json`,
        `${base}-checks.json`,
      ];
    }
    case 'search':
      return [
        ordinal === 1
          ? `search-${String(round)}.json`
          : `search-${String(round)}-${String(ordinal)}.json`,
      ];
    case 'failed-log':
      return [`failed-logs/${String(request.run)}.log`];
    case 'scratch-worktree':
      return [SCRATCH_NOTE];
    case 'run-tests':
      return [namesOfRound(round, ordinal).report];
    case 'run-target':
      return [targetLogName(round, ordinal, request.project, request.target)];
    default:
      return request satisfies never;
  }
}

export function input(name: string, what: string, text: string): InputFile {
  return { name, path: `inputs/${name}`, what, text };
}

export function json(value: unknown): string {
  return `${JSON.stringify(value, undefined, JSON_INDENT)}\n`;
}
