import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model/internal/attempt.ts';
import { readOwner } from '@better-effect/zf-effects/internal/effect-own.ts';
import type { ReleaseOutcome } from '@better-effect/zf-effects/internal/effect-types.ts';
import type { StateError, TrackerError } from '@better-effect/zf-model/internal/errors.ts';
import type { FinishDeps } from './finish-types.ts';
import { parseMarker, releasedLine } from '@better-effect/zf-process-rules/internal/markers.ts';
import type { ReleaseReason, RunRecord } from '@better-effect/zf-model/internal/model.ts';
import { withBudget, withReadBack } from '@better-effect/zf-model/internal/retry-budget.ts';
import { patchSlot } from '@better-effect/zf-state/internal/state-cell.ts';

export type SelfCheck =
  | { readonly kind: 'clean' }
  | { readonly kind: 'no-worktree' }
  | { readonly kind: 'not-clean'; readonly lines: readonly string[] };

const SELF_ARG = '--self';
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const NOT_CLEAN = 'worker-report: not clean';
const CLEAN_REASONS: readonly ReleaseReason[] = Object.freeze(['done', 'handoff']);

function selfCommand(d: FinishDeps): readonly string[] {
  const [program = 'node', ...rest] = d.selfCheckCommand;
  return [program, SOURCE_CONDITION, ...rest, SELF_ARG];
}

export function selfCheck(d: FinishDeps, run: RunRecord): Op<SelfCheck> {
  return op('self-check')(async (ctx) => {
    const path = run.worktree?.path;
    if (path === undefined) return { kind: 'no-worktree' };
    const listed = await ctx.use(attempt(d.git.worktrees()));
    if (listed.kind === 'ok' && !listed.value.some((entry) => entry.path === path)) {
      return { kind: 'no-worktree' };
    }
    const [command = 'node', ...args] = selfCommand(d);
    const ran = await ctx.use(attempt(d.exec({ command, args, cwd: path, timeout: 120_000 })));
    if (ran.kind === 'failed') {
      return { kind: 'not-clean', lines: [`self-check could not run: ${ran.error.message}`] };
    }
    if (ran.value.code === 0) return { kind: 'clean' };
    const lines = ran.value.stdout
      .split(/\r?\n/u)
      .filter((line) => line.trim() !== '' && !line.startsWith(NOT_CLEAN))
      .map((line) => line.trim());
    return { kind: 'not-clean', lines };
  });
}

export function selfCheckText(check: SelfCheck, commits: number): string {
  if (check.kind === 'clean') return 'clean';
  if (check.kind === 'no-worktree') return 'no worktree';
  const unpushed = commits > 0 ? `; commits not pushed: ${String(commits)}` : '';
  return `not clean: ${check.lines.join('; ')}${unpushed}`;
}

function agentOf(d: FinishDeps, slot: string): string {
  return d.state.get().slots.find((record) => record.slot === slot)?.agentId ?? slot;
}

function ownerRead(d: FinishDeps, run: RunRecord) {
  return attempt(withBudget(() => readOwner(d.tracker, run), { budgets: d.budgets, wait: d.wait }));
}

function releasedMarkerOf(
  d: FinishDeps,
  run: RunRecord,
  reason: ReleaseReason,
): Op<{ readonly id: number; readonly url: string } | undefined, TrackerError> {
  return op<{ errors: TrackerError }>('released-read-back')(async (ctx) => {
    const read = await ctx.use(d.tracker.comments(run.issue));
    return read.find((comment) => {
      const marker = parseMarker(comment);
      return marker?.kind === 'released' && marker.run === run.runId && marker.reason === reason;
    });
  });
}

function postOnce(d: FinishDeps, run: RunRecord, reason: ReleaseReason, body: string): Op<boolean> {
  return op('post-released-once')(async (ctx) => {
    const posted = await ctx.use(
      attempt(
        withReadBack(
          () => d.tracker.postComment(run.issue, body),
          () => releasedMarkerOf(d, run, reason),
          { budgets: d.budgets, wait: d.wait },
        ),
      ),
    );
    return posted.kind === 'ok';
  });
}

function postReleased(
  d: FinishDeps,
  slot: string,
  run: RunRecord,
  reason: ReleaseReason,
): Op<boolean> {
  const body = releasedLine({
    stage: run.state,
    worker: agentOf(d, slot),
    leaseUntil: 'none',
    reason,
    run: run.runId,
  });
  return op('post-released')(async (ctx) => {
    const deleted = await ctx.use(
      attempt(
        withBudget(() => d.tracker.deleteRef(run.claimRef), { budgets: d.budgets, wait: d.wait }),
      ),
    );
    if (deleted.kind === 'failed') return false;
    return ctx.use(postOnce(d, run, reason, body));
  });
}

function markReleased(d: FinishDeps, slot: string, run: RunRecord): Op<void, StateError> {
  return op<{ errors: StateError }>('mark-released')(async (ctx) => {
    await ctx.use(
      patchSlot(d.state, slot, (record) =>
        record.run === null
          ? record
          : { ...record, run: { ...record.run, finish: { ...record.run.finish, released: true } } },
      ),
    );
    await ctx.use(d.attempts.clearItem(run.issue));
  });
}

export function releaseClaim(
  d: FinishDeps,
  slot: string,
  run: RunRecord,
  reason: ReleaseReason,
  allowUnclean = false,
): Op<ReleaseOutcome, StateError> {
  return op<{ errors: StateError }>('release-claim')(async (ctx) => {
    if (!allowUnclean && CLEAN_REASONS.includes(reason)) {
      const check = await ctx.use(selfCheck(d, run));
      if (check.kind === 'not-clean') return 'not-clean';
    }
    const owner = await ctx.use(ownerRead(d, run));
    if (owner.kind === 'failed') return 'unknown';
    d.beatOf(slot)?.stop();
    if (owner.value.kind === 'lost') return 'lost';
    if (owner.value.kind === 'own' && !(await ctx.use(postReleased(d, slot, run, reason)))) {
      return 'unknown';
    }
    await ctx.use(markReleased(d, slot, run));
    return owner.value.kind === 'released' ? 'already' : 'released';
  });
}
