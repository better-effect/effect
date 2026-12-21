import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  attempt,
  isoOf,
  MAX_PAUSED_ROUNDS,
  RUN_FILES,
  SELF_CHECK_CAUSE,
} from '@better-effect/zf-model';
import type { StateError, FailureClass, RunOutcome } from '@better-effect/zf-model';
import { endingOf, heldOf, patchRun, roundOrFail } from './finish-common.ts';
import type { Held } from './finish-common.ts';
import { releaseClaim, selfCheck, selfCheckText } from './finish-release.ts';
import type { SelfCheck } from './finish-release.ts';
import { afterRun, RELEASE_OF, WORKTREE_OF } from './finish-state.ts';
import type { WorktreeMode } from './finish-state.ts';
import { traceBody } from './finish-trace.ts';
import type { Ending, FinishDeps, FinishRequest, FinishResult } from './finish-types.ts';
import { endedText, roomPathOf, slotRoomPathOf } from '@better-effect/zf-worktrees';
import { removeWorktree } from './finish-worktree.ts';
import type { WorktreeEnd } from './finish-worktree.ts';
import { parseMarker } from '@better-effect/zf-process-rules';

export interface CloseInput {
  readonly d: FinishDeps;
  readonly r: FinishRequest;
  readonly slot: string;
  readonly ending: Ending;
}

const FATAL: readonly FailureClass[] = Object.freeze(['credentials-lost', 'permission-denied']);
const START_STAMP = Object.freeze(/@(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/u);

function runOutcomeOf(outcome: Ending['outcome']): RunOutcome {
  return outcome === 'needs-input' ? 'failed' : outcome;
}

function startOf(run: string, fallback: number): number {
  const m = START_STAMP.exec(run);
  return m === null
    ? fallback
    : Date.UTC(
        Number(m[1]),
        Number(m[2]) - 1,
        Number(m[3]),
        Number(m[4]),
        Number(m[5]),
        Number(m[6]),
      );
}

function unpushedOf(d: FinishDeps, held: Held): Op<number> {
  return op('finish-unpushed')(async (ctx) => {
    const path = held.run.worktree?.path;
    if (path === undefined) return 0;
    const head = await ctx.use(attempt(d.git.head(path)));
    const remote = await ctx.use(attempt(d.git.remoteHead(`issue-${String(held.run.issue)}`)));
    const count = await ctx.use(attempt(d.git.countCommits(path, 'origin/main..HEAD')));
    const same = head.kind === 'ok' && remote.kind === 'ok' && head.value === remote.value;
    return count.kind === 'ok' && !same ? count.value : 0;
  });
}

function traceText(
  c: CloseInput,
  held: Held,
  check: string,
  ends: readonly WorktreeEnd[],
): Op<string, StateError> {
  return op<{ errors: StateError }>('finish-trace-text')(async (ctx) => {
    const { d, ending } = c;
    const usage = ending.made ? { tokens: 0, cost: 0 } : await ctx.use(d.usageOf(held.run));
    const kept = ends.flatMap((end) =>
      end.kind === 'kept' ? [`worktree kept: ${end.path} (${end.why})`] : [],
    );
    return traceBody({
      agentId: held.slot.agentId,
      model: held.slot.model,
      runId: held.run.runId,
      outcome: runOutcomeOf(ending.outcome),
      offPath: ending.offPath,
      usage,
      read: ending.read,
      selfCheck: check,
      cause: ending.cause,
      kept: [...kept, ...ending.extra],
      route: ending.routeLine,
      retry: ending.retry,
      stop: ending.stop,
      processFolder: d.processFolder,
    });
  });
}

function hasTrace(d: FinishDeps, held: Held): Op<boolean> {
  return op('finish-has-trace')(async (ctx) => {
    const comments = await ctx.use(attempt(d.tracker.comments(held.run.issue)));
    if (comments.kind === 'failed') return false;
    return comments.value.some((comment) => {
      const marker = parseMarker(comment);
      return marker?.kind === 'trace' && marker.run === held.run.runId;
    });
  });
}

function postTrace(
  c: CloseInput,
  held: Held,
  check: string,
  ends: readonly WorktreeEnd[],
): Op<void, StateError> {
  return op<{ errors: StateError }>('finish-post-trace')(async (ctx) => {
    if (held.run.finish.tracePosted || c.ending.noWrite) return;
    if (!(await ctx.use(hasTrace(c.d, held)))) {
      const body = await ctx.use(traceText(c, held, check, ends));
      const posted = await ctx.use(attempt(c.d.tracker.postComment(held.run.issue, body)));
      if (posted.kind === 'failed') return;
    }
    await ctx.use(
      patchRun(c.d, c.slot, (run) => ({ ...run, finish: { ...run.finish, tracePosted: true } })),
    );
  });
}

function modeOf(c: CloseInput): WorktreeMode {
  const { ending } = c;
  if (ending.noWrite) return 'keep';
  if (ending.keepWorktree && (c.r.stopping !== 'none' || ending.outcome !== 'failed')) {
    return 'keep';
  }
  return WORKTREE_OF[ending.outcome];
}

function removal(c: CloseInput, held: Held): Op<readonly WorktreeEnd[], StateError> {
  return op<{ errors: StateError }>('finish-removal')(async (ctx) => {
    const mode = modeOf(c);
    if (mode === 'keep') {
      const path = held.run.worktree?.path;
      return path === undefined ? [] : [{ path, kind: 'kept', why: 'the outcome keeps it' }];
    }
    if (held.run.finish.worktreeRemoved) return [];
    const ends = await ctx.use(removeWorktree(c.d, held.run, mode));
    if (ends.every((end) => end.kind !== 'kept')) {
      await ctx.use(
        patchRun(c.d, c.slot, (run) => ({
          ...run,
          finish: { ...run.finish, worktreeRemoved: true },
        })),
      );
    }
    return ends;
  });
}

type Ended = { readonly kind: 'free' } | { readonly kind: 'held'; readonly why: string };

function heldWhy(outcome: 'needs-person' | 'deferred'): string {
  return outcome === 'needs-person'
    ? 'the harness did not exit'
    : 'the end of the harness was deferred';
}

function endStep(c: CloseInput, held: Held): Op<Ended, StateError> {
  return op<{ errors: StateError }>('finish-end-session')(async (ctx) => {
    if (held.run.finish.cleared) return { kind: 'free' };
    const outcome = await ctx.use(
      c.d.endSession(c.slot, `${held.run.runDir}/${RUN_FILES.transcript}`),
    );
    if (outcome === 'needs-person' || outcome === 'deferred') {
      return { kind: 'held', why: heldWhy(outcome) };
    }
    await ctx.use(
      patchRun(c.d, c.slot, (run) => ({ ...run, finish: { ...run.finish, cleared: true } })),
    );
    return { kind: 'free' };
  });
}

function roomPathOfHeld(c: CloseInput, held: Held): Op<string> {
  const { mainClone, worktreesFolder } = c.d;
  const own = roomPathOf(mainClone, worktreesFolder, held.run.runId);
  const slotRoom = slotRoomPathOf(mainClone, worktreesFolder, held.slot.slot);
  return op('finish-room-path')(async (ctx) => {
    if (held.slot.role !== 'worker') return own;
    const mark = await ctx.use(attempt(c.d.git.readWorktreeMark(slotRoom)));
    return mark.kind === 'ok' && mark.value === held.run.runId ? slotRoom : own;
  });
}

function keptWhole(c: CloseInput, held: Held, why: string): Op<readonly WorktreeEnd[]> {
  return op('finish-kept-whole')(async (ctx) => {
    const path = held.run.worktree?.path ?? (await ctx.use(roomPathOfHeld(c, held)));
    return [{ path, kind: 'kept', why }];
  });
}

type Released =
  | { readonly kind: 'ok' }
  | { readonly kind: 'again'; readonly ending: Ending }
  | { readonly kind: 'out'; readonly value: FinishResult };

function releaseStep(c: CloseInput, held: Held, check: SelfCheck): Op<Released, StateError> {
  return op<{ errors: StateError }>('finish-release')(async (ctx) => {
    const { d, ending } = c;
    const reason = ending.releaseReason;
    if (
      RELEASE_OF[ending.outcome] === 'none' ||
      reason === undefined ||
      ending.noWrite ||
      held.run.finish.released
    ) {
      return { kind: 'ok' };
    }
    const outcome = await ctx.use(releaseClaim(d, c.slot, held.run, reason, ending.moved));
    if (outcome === 'released' || outcome === 'already') return { kind: 'ok' };
    if (outcome === 'lost')
      return { kind: 'again', ending: endingOf({ outcome: 'ownership-lost' }) };
    if (outcome === 'unknown') {
      return {
        kind: 'again',
        ending: endingOf({
          outcome: 'failed',
          cause: 'release-unknown',
          noWrite: true,
          keepWorktree: true,
        }),
      };
    }
    return ctx.use(notClean(c, held, check));
  });
}

function notClean(c: CloseInput, held: Held, check: SelfCheck): Op<Released, StateError> {
  return op<{ errors: StateError }>('finish-not-clean')(async (ctx) => {
    if (check.kind === 'could-not-run') {
      return {
        kind: 'again',
        ending: endingOf({
          outcome: 'failed',
          releaseReason: 'stopped',
          cause: SELF_CHECK_CAUSE,
          keepWorktree: true,
        }),
      };
    }
    const step = await ctx.use(
      roundOrFail(c.d, c.slot, held.run, {
        cause: 'release-not-clean',
        lines: ['The worktree is not clean: commit and push first, then write the result again.'],
        files: [],
        effectsDone: held.run.effectsDone,
      }),
    );
    if (step.kind === 'out') return { kind: 'out', value: step.value };
    return {
      kind: 'again',
      ending: endingOf({
        outcome: 'failed',
        releaseReason: 'stopped',
        cause: 'release-not-clean',
        keepWorktree: true,
      }),
    };
  });
}

function finished(c: CloseInput, held: Held): Op<FinishResult, StateError> {
  return op<{ errors: StateError }>('finish-finished')(async (ctx) => {
    const { d, ending } = c;
    const now = d.clock.now();
    const usage = ending.made ? { tokens: 0, cost: 0 } : await ctx.use(d.usageOf(held.run));
    const minutes = Math.max(0, Math.round((now - startOf(held.run.runId, now)) / 60_000));
    await ctx.use(
      attempt(
        d.files.write(held.run.runDir, RUN_FILES.ended, endedText(held.run.runId, isoOf(now))),
      ),
    );
    await ctx.use(
      d.state.update((state) =>
        afterRun(
          state,
          c.slot,
          {
            outcome: ending.outcome,
            released: ending.releaseReason,
            made: ending.made,
            cause: ending.cause,
            kept: ending.kept,
            moved: ending.moved,
          },
          now,
          d.cooldownMs,
          d.breakerMs,
        ),
      ),
    );
    d.log.event({
      slot: c.slot,
      runId: held.run.runId,
      event: 'run-ended',
      detail: {
        outcome: ending.outcome,
        cause: ending.cause ?? null,
        reason: ending.reason ?? ending.stop ?? null,
        at: isoOf(now),
        state: held.run.state,
        issue: held.run.issue,
        harness: held.slot.harness,
        model: held.slot.model,
        tokens: usage.tokens === 'unknown' ? null : usage.tokens,
      },
    });
    d.log.line(
      c.slot,
      `#${String(held.run.issue)} ${held.run.state}  ${ending.outcome}  ${String(minutes)}m  ${String(usage.tokens)} tokens`,
    );
    const fatal = FATAL.find((cls) => cls === ending.cause);
    return {
      kind: 'finished',
      summary: {
        slot: c.slot,
        issue: held.run.issue,
        state: held.run.state,
        outcome: ending.outcome,
        minutes,
        tokens: usage.tokens === 'unknown' ? undefined : usage.tokens,
      },
      runDir: held.run.runDir,
      fatal,
    };
  });
}

function continued(c: CloseInput, held: Held): Op<FinishResult, StateError> {
  return op<{ errors: StateError }>('finish-continue')(async (ctx) => {
    const claimed = await ctx.use(c.d.continuePaused(c.slot));
    return {
      kind: 'continued',
      claimed,
      summary: {
        slot: c.slot,
        issue: held.run.issue,
        state: held.run.state,
        outcome: 'paused',
        minutes: 0,
        tokens: undefined,
      },
    };
  });
}

function pausedStep(c: CloseInput, held: Held): Op<CloseInput | undefined, StateError> {
  return op<{ errors: StateError }>('finish-paused')(async (ctx) => {
    const rounds = held.run.pausedRounds + 1;
    if (rounds > MAX_PAUSED_ROUNDS) {
      return {
        ...c,
        ending: endingOf({
          outcome: 'failed',
          releaseReason: 'stopped',
          cause: 'paused-too-often',
          keepWorktree: true,
        }),
      };
    }
    await ctx.use(patchRun(c.d, c.slot, (run) => ({ ...run, pausedRounds: rounds })));
    await ctx.use(
      attempt(
        c.d.beatOf(c.slot)?.beatNow() ?? op('no-beat')(async () => Promise.resolve(undefined)),
      ),
    );
    return undefined;
  });
}

type Prepared =
  | { readonly kind: 'go'; readonly held: Held; readonly text: string }
  | { readonly kind: 'done'; readonly value: FinishResult };

function prepare(c: CloseInput): Op<Prepared, StateError> {
  return op<{ errors: StateError }>('finish-prepare')(async (ctx) => {
    const held = heldOf(c.d, c.slot);
    if (held === undefined) return { kind: 'done', value: { kind: 'no-run' } };
    const { d, ending } = c;
    await ctx.use(
      patchRun(d, c.slot, (run) => ({
        ...run,
        outcome: ending.outcome,
        cause: ending.cause ?? null,
        releaseReason: ending.releaseReason ?? null,
      })),
    );
    const check =
      held.run.worktree === null
        ? { kind: 'no-worktree' as const }
        : await ctx.use(selfCheck(d, held.run));
    const text = selfCheckText(check, await ctx.use(unpushedOf(d, held)));
    const released = await ctx.use(releaseStep(c, held, check));
    if (released.kind === 'out') return { kind: 'done', value: released.value };
    if (released.kind === 'again') {
      return { kind: 'done', value: await ctx.use(close({ ...c, ending: released.ending })) };
    }
    return { kind: 'go', held, text };
  });
}

function continues(c: CloseInput): boolean {
  return c.ending.outcome === 'paused' && !c.ending.kept && c.r.stopping === 'none';
}

export function close(c: CloseInput): Op<FinishResult, StateError> {
  return op<{ errors: StateError }>('finish-close')(async (ctx) => {
    const prepared = await ctx.use(prepare(c));
    if (prepared.kind === 'done') return prepared.value;
    const { held, text } = prepared;
    if (continues(c)) {
      const redo = await ctx.use(pausedStep(c, held));
      if (redo !== undefined) return ctx.use(close(redo));
    }
    const fresh = heldOf(c.d, c.slot) ?? held;
    const stopped = await ctx.use(endStep(c, fresh));
    const ends =
      stopped.kind === 'held'
        ? await ctx.use(keptWhole(c, fresh, stopped.why))
        : await ctx.use(removal(c, heldOf(c.d, c.slot) ?? fresh));
    const posting = heldOf(c.d, c.slot) ?? fresh;
    await ctx.use(postTrace(c, posting, text, ends));
    const settled = heldOf(c.d, c.slot) ?? fresh;
    return continues(c) ? ctx.use(continued(c, settled)) : ctx.use(finished(c, settled));
  });
}
