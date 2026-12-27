import type { Op } from '@better-effect/kernel';
import { isFunction, isRecordOrArray, propertyOf } from '@better-effect/kernel/guards';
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

const PACING_MEMBERS: Readonly<Record<keyof TrackerPacing, true>> = Object.freeze({
  may: true,
  first: true,
  shared: true,
  watched: true,
  held: true,
  heldAt: true,
  budget: true,
  laneReport: true,
  heldItems: true,
  prefetch: true,
  flush: true,
  ghRead: true,
  pausedUntil: true,
  pauseUntil: true,
  ciRuns: true,
  ciTexts: true,
  changes: true,
});

export const isPacingMember = (name: string): boolean => Object.hasOwn(PACING_MEMBERS, name);

function sameShape<P extends object>(view: unknown, port: P): view is P {
  if (typeof view !== 'object' || view === null) return false;
  return Object.entries(port).every(
    ([key, member]) =>
      isPacingMember(key) || !isFunction(member) || propertyOf(view, key, isFunction) !== undefined,
  );
}

function viewOf<P extends object>(port: P, key: string): P {
  const view = propertyOf(port, key, isRecordOrArray);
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
  return propertyOf(port, 'heldAt', isHeldAt)?.(issue);
}

export function heldOf<P extends object>(port: P): P {
  return viewOf(port, 'held');
}
