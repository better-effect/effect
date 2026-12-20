import type { ResultRequest, WorkOrder } from '@better-effect/zf-model/internal/documents.ts';
import type { StateError } from '@better-effect/zf-model/internal/errors.ts';
import type { InputFile, TransitionRowView } from './inputs.ts';
import type { WorktreeRecord } from '@better-effect/zf-model/internal/model.ts';
import type { Exec } from '@better-effect/zf-ports/internal/exec.ts';
import type { GitPort } from '@better-effect/zf-ports/internal/git.ts';
import type { TrackerPort } from '@better-effect/zf-ports/internal/tracker.ts';
import type { MarkerText } from '@better-effect/zf-process-rules/internal/route-facts.ts';
import type { RunFiles } from '@better-effect/zf-state/internal/run-files.ts';
import type { SerialLock } from '@better-effect/zf-model/internal/serial-lock.ts';
import type { StopSignal } from '@better-effect/zf-worktrees/internal/prepare.ts';
import type { Claimed } from '@better-effect/zf-claims/internal/claim-types.ts';
import type { FollowUpCause } from './work-order-text.ts';
import type { Op } from '@better-effect/kernel';

export type InputRequest = ResultRequest;
export interface RequestContext {
  readonly tracker: TrackerPort;
  readonly git: GitPort;
  readonly exec: Exec;
  readonly files: RunFiles;
  readonly lock: SerialLock;
  readonly mainClone: string;
  readonly worktreesFolder: string;
  readonly nxCacheFolder: string;
  readonly questionQueue: number;
  readonly markerTexts: readonly MarkerText[];
  readonly rows: readonly TransitionRowView[];
  readonly signal: StopSignal;
  readonly now: () => number;
  readonly record: (patch: {
    readonly worktree?: WorktreeRecord;
    readonly rounds?: number;
  }) => Op<void, StateError>;
}
export interface RequestRun {
  readonly order: WorkOrder;
  readonly rounds: number;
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
      readonly cause: 'too-many-input-rounds' | 'result-invalid' | 'run-folder-unwritable';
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
      }
    | undefined;
  readonly failed: readonly string[];
  readonly stopped: boolean;
}

export const SEARCH_LIMIT = 20;
export const SCRATCH_NOTE = 'scratch-worktree.txt';
const JSON_INDENT = 2;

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
