import { notImplemented } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { TrackerError } from '@better-effect/zf-model';
import type { ChangeFeedPort } from './change-feed.ts';
import type { ClaimRefReads, ClaimRefsPort } from './claim-refs-port.ts';
import type { CiRunsPort } from './gate-executor.ts';
import type { CiTextsPort } from './request-executor.ts';
import type { TrackerBudget, WriteLaneReport } from './gh-budget.ts';
import type { HeldItems, ItemsOptions } from './held-items.ts';
import type { IssueTrackerPort } from './issue-tracker-port.ts';
import type { MergeQueuePort } from './merge-queue-port.ts';
import type { PullRequestPort } from './pull-request-port.ts';

export type TrackerMethods = IssueTrackerPort & ClaimRefsPort & PullRequestPort & MergeQueuePort;

export type PauseEnds = Readonly<Record<string, number>>;

export type GhRead = (
  args: readonly string[],
  options: { readonly timeoutMs: number; readonly pageRows?: number },
) => Op<string, TrackerError>;

export interface TrackerPacing {
  readonly may?: TrackerMethods;
  readonly first?: TrackerMethods;
  readonly shared?: TrackerMethods;
  readonly watched?: TrackerMethods;
  readonly held?: TrackerMethods;
  readonly heldAt?: (issue: number) => number | undefined;
  readonly budget?: () => TrackerBudget | undefined;
  readonly laneReport?: () => WriteLaneReport;
  readonly heldItems?: (
    numbers: readonly number[],
    options?: ItemsOptions,
  ) => Op<HeldItems, TrackerError>;
  readonly prefetch?: (numbers: readonly number[], options?: ItemsOptions) => Op<void>;
  readonly flush?: () => void;
  readonly ghRead?: GhRead;
  readonly pausedUntil?: () => PauseEnds;
  readonly pauseUntil?: (ends: PauseEnds) => void;
  readonly ciRuns?: CiRunsPort;
  readonly ciTexts?: CiTextsPort;
  readonly changes?: ChangeFeedPort;
}

export type TrackerPort = TrackerMethods & TrackerPacing & ClaimRefReads;

const PACING_KEYS: readonly string[] = Object.freeze([
  'may',
  'first',
  'shared',
  'watched',
  'held',
  'heldAt',
  'budget',
  'laneReport',
  'heldItems',
  'prefetch',
  'flush',
  'ghRead',
  'pausedUntil',
  'pauseUntil',
  'ciRuns',
  'ciTexts',
  'changes',
]);

export const isPacingMember: (name: string) => boolean = notImplemented;

function sameShape<P extends object>(view: unknown, port: P): view is P {
  if (typeof view !== 'object' || view === null) return false;
  return Object.keys(port).every(
    (key) =>
      PACING_KEYS.includes(key) ||
      typeof Reflect.get(port, key) !== 'function' ||
      typeof Reflect.get(view, key) === 'function',
  );
}

function viewOf<P extends object>(port: P, key: string): P {
  const view: unknown = Reflect.get(port, key);
  return sameShape(view, port) ? view : port;
}

export function mayOf<P extends object>(port: P): P {
  return viewOf(port, 'may');
}

export function sharedOf<P extends object>(port: P): P {
  return viewOf(port, 'shared');
}

export function watchedOf<P extends object>(port: P): P {
  const view = viewOf(port, 'watched');
  return view === port ? sharedOf(port) : view;
}

type HeldAt = NonNullable<TrackerPacing['heldAt']>;

function isHeldAt(value: unknown): value is HeldAt {
  return typeof value === 'function';
}

export function heldAtOf(port: object, issue: number): number | undefined {
  const at: unknown = Reflect.get(port, 'heldAt');
  return isHeldAt(at) ? at(issue) : undefined;
}

export function heldOf<P extends object>(port: P): P {
  return viewOf(port, 'held');
}
