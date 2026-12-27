import { all } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { closesLineOf } from '@better-effect/tools-pick/model';
import type { TrackerError } from '@better-effect/zf-model';
import { attempt, isUnsent } from '@better-effect/zf-model';
import { sharedOf } from '@better-effect/zf-ports';
import type { IssueTrackerPort, Log, PullLabels, PullRequestPort } from '@better-effect/zf-ports';

export const STAGE_PREFIX = 'stage:';

export type StageKeepWhy = 'same' | 'many-stages';
export type StageRepair =
  | { readonly kind: 'none'; readonly why: StageKeepWhy }
  | {
      readonly kind: 'repair';
      readonly label: string | undefined;
      readonly add: readonly string[];
      readonly remove: readonly string[];
    };
export type StageCopyEnd =
  | {
      readonly kind: 'copied';
      readonly label: string | undefined;
      readonly added: readonly string[];
      readonly removed: readonly string[];
    }
  | { readonly kind: 'kept'; readonly why: StageKeepWhy | 'not-open' | 'not-closing' };
export type StageCopySource = 'swap' | 'open-pr' | 'rebuild';
export type StageCopyTracker = Pick<IssueTrackerPort, 'issue'> &
  Pick<PullRequestPort, 'pullLabels' | 'labelPull'>;
export interface StageCopyInput {
  readonly issue: number;
  readonly pull: number;
  readonly source: StageCopySource;
  readonly slot?: string;
  readonly runId?: string;
}

export function closedIssueOf(body: string): number | undefined {
  return closesLineOf(body);
}

export function stageRepairOf(
  issueLabels: readonly string[],
  pullLabels: readonly string[],
): StageRepair {
  const stages = issueLabels.filter((label) => label.startsWith(STAGE_PREFIX));
  if (stages.length > 1) return { kind: 'none', why: 'many-stages' };
  const [label] = stages;
  const add = label === undefined || pullLabels.includes(label) ? [] : [label];
  const remove = pullLabels.filter((held) => held.startsWith(STAGE_PREFIX) && held !== label);
  if (add.length === 0 && remove.length === 0) return { kind: 'none', why: 'same' };
  return { kind: 'repair', label, add, remove };
}

function keptOf(view: PullLabels, issue: number): StageCopyEnd | undefined {
  if (view.state !== 'open') return { kind: 'kept', why: 'not-open' };
  if (closedIssueOf(view.body) !== issue) return { kind: 'kept', why: 'not-closing' };
  return undefined;
}

export function copyStageToPull(
  tracker: StageCopyTracker,
  input: StageCopyInput,
): Op<StageCopyEnd, TrackerError> {
  return op<{ errors: TrackerError }>('copy-stage-to-pull')(async (ctx) => {
    const issueReader = input.source === 'swap' ? sharedOf(tracker) : tracker;
    const first =
      input.source === 'rebuild' ? await ctx.use(tracker.pullLabels(input.pull)) : undefined;
    const early = first === undefined ? undefined : keptOf(first, input.issue);
    if (early !== undefined) return early;
    const [issue, view] =
      first === undefined
        ? await ctx.use(all([issueReader.issue(input.issue), tracker.pullLabels(input.pull)]))
        : [await ctx.use(tracker.issue(input.issue)), first];
    const kept = keptOf(view, input.issue);
    if (kept !== undefined) return kept;
    const repair = stageRepairOf(issue.labels, view.labels);
    if (repair.kind === 'none') return { kind: 'kept', why: repair.why };
    await ctx.use(tracker.labelPull(input.pull, { add: repair.add, remove: repair.remove }));
    return { kind: 'copied', label: repair.label, added: repair.add, removed: repair.remove };
  });
}

function where(input: StageCopyInput): { readonly slot?: string; readonly runId?: string } {
  return {
    ...(input.slot === undefined ? {} : { slot: input.slot }),
    ...(input.runId === undefined ? {} : { runId: input.runId }),
  };
}

export function copyStageLogged(
  ports: { readonly tracker: StageCopyTracker; readonly log: Log },
  input: StageCopyInput,
): Op<StageCopyEnd | 'unsent' | undefined> {
  return op('copy-stage-logged')(async (ctx) => {
    const { log } = ports;
    const base = { issue: input.issue, pull: input.pull, source: input.source };
    const got = await ctx.use(attempt(copyStageToPull(ports.tracker, input)));
    if (got.kind === 'failed') {
      const { class: failureClass, message } = got.error;
      log.event({
        ...where(input),
        event: 'stage-copy-failed',
        detail: { ...base, class: failureClass, message },
      });
      return isUnsent(got.error) ? 'unsent' : undefined;
    }
    const end = got.value;
    if (end.kind === 'copied') {
      log.event({
        ...where(input),
        event: 'stage-copied',
        detail: {
          ...base,
          label: end.label ?? '',
          added: [...end.added],
          removed: [...end.removed],
        },
      });
    } else if (end.why !== 'same') {
      log.event({
        ...where(input),
        event: 'stage-copy-skipped',
        detail: { ...base, why: end.why },
      });
    }
    return end;
  });
}
