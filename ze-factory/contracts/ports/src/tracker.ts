import type { ClaimRefsPort } from './claim-refs-port.ts';
import type { TrackerBudget } from './gh-budget.ts';
import type { IssueTrackerPort } from './issue-tracker-port.ts';
import type { MergeQueuePort } from './merge-queue-port.ts';
import type { PullRequestPort } from './pull-request-port.ts';

export type TrackerMethods = IssueTrackerPort & ClaimRefsPort & PullRequestPort & MergeQueuePort;

export interface TrackerPacing {
  readonly may?: TrackerMethods;
  readonly shared?: TrackerMethods;
  readonly budget?: () => TrackerBudget | undefined;
}

export type TrackerPort = TrackerMethods & TrackerPacing;

const PACING_KEYS: readonly string[] = Object.freeze(['may', 'shared', 'budget']);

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
