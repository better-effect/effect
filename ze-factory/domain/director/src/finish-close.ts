import { all } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { NO_LIMIT } from '@better-effect/zf-model';
import { isKnownMark, pauseMarkOf, withMark } from './progress.ts';
import {
  attempt,
  isoOf,
  isRunnerFaultCause,
  RUN_FILES,
  RUNNER_FAULT_CLASS,
  runEndClassOf,
  timedBy,
} from '@better-effect/zf-model';
import type { StateError, FailureClass, OpMeter, Usage } from '@better-effect/zf-model';
import { endingOf, heldOf, patchRun } from './finish-common.ts';
import type { Held } from './finish-common.ts';
import { ENDING_FILE, endingText } from './finish-close-ending.ts';
import { unknownBound } from './finish-release-bound.ts';
import { selfCheck, selfCheckText } from './finish-release.ts';
import type { SelfCheck } from './finish-release.ts';
import { releaseStep } from './finish-release-step.ts';
import { afterRun, WORKTREE_OF } from './finish-state.ts';
import type { WorktreeMode } from './finish-state.ts';
import { detaches, traceStep } from './finish-tail.ts';
import { endedFactsOf, logEnded } from './finish-ended.ts';
import { settleLinks } from '@better-effect/zf-effects';
import { sessionEnded } from './finish-end-session.ts';
import { settleEnd } from './holds.ts';
import type { CloseInput, Ending, FinishDeps, FinishResult, SessionEnd } from './finish-types.ts';
import { endedText, roomPathOf, slotRoomPathOf, unpushedCount } from '@better-effect/zf-worktrees';
import { branchOf, endScratches, removeWorktree } from './finish-worktree.ts';
import type { WorktreeEnd } from './finish-worktree.ts';
import { planRefreshLines } from './plan-refresh-record.ts';
import { setRoomsAside } from './finish-room-aside.ts';

const FATAL: readonly FailureClass[] = Object.freeze(['credentials-lost', 'permission-denied']);

function fatalOf(cause: string | undefined): FailureClass | typeof RUNNER_FAULT_CLASS | undefined {
  return isRunnerFaultCause(cause) ? RUNNER_FAULT_CLASS : FATAL.find((cls) => cls === cause);
}

function meterOf(c: CloseInput): OpMeter | undefined {
  return c.d.meterOf?.(c.slot);
}

function unpushedOf(d: FinishDeps, held: Held): Op<number> {
  return op('finish-unpushed')(async (ctx) => {
    const path = held.run.worktree?.path;
    if (path === undefined) return 0;
    const head = await ctx.use(attempt(d.git.head(path)));
    const remote = await ctx.use(attempt(d.git.remoteHead(branchOf(held.run))));
    const count = await ctx.use(unpushedCount(d.git, { path, branch: branchOf(held.run) }));
    const same = head.kind === 'ok' && remote.kind === 'ok' && head.value === remote.value;
    return count.ok && !same ? count.count : 0;
  });
}

function modeOf(c: CloseInput): WorktreeMode {
  const { ending } = c;
  if (ending.noWrite) return 'keep';
  if (ending.keepWorktree && (c.r.stopping !== 'none' || ending.outcome !== 'failed')) {
    return 'keep';
  }
  const mode = WORKTREE_OF[ending.outcome];
  return ending.toPlan && mode === 'remove' ? 'remove-when-clean' : mode;
}

function lateScratches(c: CloseInput, held: Held): boolean {
  return c.d.lateScratches === true && held.run.worktree !== null && detaches(c, held);
}

function lateOf(c: CloseInput, held: Held): Op<readonly WorktreeEnd[], StateError> {
  const mode = modeOf(c);
  return mode === 'keep'
    ? endScratches(c.d, held.run)
    : removeWorktree(c.d, held.run, mode, 'scratches');
}

function removal(c: CloseInput, held: Held, late: boolean): Op<readonly WorktreeEnd[], StateError> {
  return op<{ errors: StateError }>('finish-removal')(async (ctx) => {
    const mode = modeOf(c);
    if (mode === 'keep') {
      const path = held.run.worktree?.path;
      const own: readonly WorktreeEnd[] =
        path === undefined ? [] : [{ path, kind: 'kept', why: 'the outcome keeps it' }];
      const skip = late || continues(c);
      return skip ? own : [...own, ...(await ctx.use(endScratches(c.d, held.run)))];
    }
    if (held.run.finish.worktreeRemoved) return [];
    const ends = await ctx.use(removeWorktree(c.d, held.run, mode, late ? 'own' : 'all'));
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

function keptWhole(c: CloseInput, held: Held, why: string): Op<readonly WorktreeEnd[], StateError> {
  return op<{ errors: StateError }>('finish-kept-whole')(async (ctx) => {
    const path = held.run.worktree?.path ?? (await ctx.use(roomPathOfHeld(c, held)));
    return [{ path, kind: 'kept', why }, ...(await ctx.use(endScratches(c.d, held.run, why)))];
  });
}

function finished(
  c: CloseInput,
  held: Held,
  usage: Usage | undefined,
): Op<FinishResult, StateError> {
  return op<{ errors: StateError }>('finish-finished')(async (ctx) => {
    const { d, ending } = c;
    const now = d.clock.now();
    const facts = endedFactsOf(c, held, now);
    await ctx.use(
      attempt(d.files.write(held.run.runDir, RUN_FILES.ended, endedText(held.run.runId, facts.at))),
    );
    if (usage !== undefined) logEnded(d.log, facts, usage);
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
            stage: held.run.state,
          },
          now,
          d.cooldownMs,
          d.breakerMs,
          d.failureWindowMs,
          d.windows,
        ),
      ),
    );
    await ctx.use(
      settleEnd(
        { state: d.state, log: d.log, breakers: d.breakers },
        {
          slot: c.slot,
          vendor: held.slot.vendor,
          class: runEndClassOf(ending.outcome, ending.cause),
          cause: ending.cause,
        },
        now,
      ),
    );
    const fatal = fatalOf(ending.cause);
    return {
      kind: 'finished',
      summary: {
        slot: c.slot,
        issue: held.run.issue,
        state: held.run.state,
        outcome: facts.outcome,
        minutes: facts.minutes,
        tokens: usage === undefined || usage.tokens === 'unknown' ? undefined : usage.tokens,
      },
      runDir: held.run.runDir,
      fatal,
    };
  });
}

function continued(c: CloseInput, held: Held): Op<FinishResult, StateError> {
  return op<{ errors: StateError }>('finish-continue')(async (ctx) => {
    const result = await ctx.use(c.d.continuePaused(c.slot));
    if (result.kind === 'refused') {
      if (result.held === 'new-claim') return { kind: 'no-run' };
      return ctx.use(
        close({
          ...c,
          ending: endingOf({
            outcome: 'failed',
            releaseReason: 'stopped',
            cause: `continue-refused: ${result.why}`,
            keepWorktree: true,
          }),
        }),
      );
    }
    return {
      kind: 'continued',
      claimed: result.claimed,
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
    const mark =
      c.d.pausedRounds === NO_LIMIT ? await ctx.use(pauseMarkOf(c.d, held.run)) : undefined;
    if (rounds > c.d.pausedRounds || isKnownMark(held.run, mark)) {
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
    await ctx.use(patchRun(c.d, c.slot, (run) => withMark({ ...run, pausedRounds: rounds }, mark)));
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

function mayWrite(ending: Ending): boolean {
  return !ending.noWrite && ending.outcome !== 'ownership-lost';
}

function checkOf(d: FinishDeps, held: Held): Op<SelfCheck> {
  return held.run.worktree === null
    ? op('finish-no-worktree')(async () => Promise.resolve({ kind: 'no-worktree' as const }))
    : selfCheck(d, held.run);
}

function prepare(c: CloseInput): Op<Prepared, StateError> {
  return op<{ errors: StateError }>('finish-prepare')(async (ctx) => {
    const held = heldOf(c.d, c.slot);
    if (held === undefined) return { kind: 'done', value: { kind: 'no-run' } };
    const bound = unknownBound(c);
    if (bound !== undefined) return { kind: 'done', value: bound };
    const { d, ending } = c;
    await ctx.use(
      patchRun(d, c.slot, (run) => ({
        ...run,
        outcome: ending.outcome,
        cause: ending.cause ?? null,
        releaseReason: ending.releaseReason ?? null,
      })),
    );
    await ctx.use(
      attempt(
        d.files.write(
          held.run.runDir,
          ENDING_FILE,
          endingText(held.run.runId, ending, isoOf(d.clock.now())),
        ),
      ),
    );
    const { check, unpushed } = await ctx.use(
      all({
        check: timedBy(meterOf(c), 'close:check', checkOf(d, held)),
        unpushed: timedBy(meterOf(c), 'close:unpushed', unpushedOf(d, held)),
      }),
    );
    const text = selfCheckText(check, unpushed);
    if (mayWrite(ending)) await ctx.use(settleLinks(d, { slot: c.slot, run: held.run }));
    const released = await ctx.use(
      timedBy(meterOf(c), 'close:release', releaseStep(c, held, check)),
    );
    if (released.kind === 'out') return { kind: 'done', value: released.value };
    if (released.kind === 'again') {
      return { kind: 'done', value: await ctx.use(close({ ...c, ending: released.ending })) };
    }
    return { kind: 'go', held, text };
  });
}

function asideOf(c: CloseInput, held: Held): Op<readonly WorktreeEnd[]> {
  return setRoomsAside(c.d, { slot: held.slot.slot, role: held.slot.role, run: held.run });
}

function endsOf(
  c: CloseInput,
  fresh: Held,
  stopped: SessionEnd,
  late: boolean,
): Op<readonly WorktreeEnd[], StateError> {
  return op<{ errors: StateError }>('finish-ends')(async (ctx) => {
    if (stopped.kind === 'held') return ctx.use(keptWhole(c, fresh, stopped.why));
    const ends = await ctx.use(removal(c, heldOf(c.d, c.slot) ?? fresh, late));
    if (continues(c)) return ends;
    return [...ends, ...(await ctx.use(asideOf(c, heldOf(c.d, c.slot) ?? fresh)))];
  });
}

function continues(c: CloseInput): boolean {
  return c.ending.outcome === 'paused' && !c.ending.kept && c.r.stopping === 'none';
}

interface Closing {
  readonly fresh: Held;
  readonly stopped: SessionEnd;
  readonly text: string;
}

function endsThenTrace(c: CloseInput, input: Closing): Op<Usage | undefined, StateError> {
  return op<{ errors: StateError }>('finish-ends-then-trace')(async (ctx) => {
    const { fresh, stopped, text } = input;
    const later = stopped.kind !== 'held' && lateScratches(c, heldOf(c.d, c.slot) ?? fresh);
    const work = endsOf(c, fresh, stopped, later);
    const ends = await ctx.use(timedBy(meterOf(c), 'close:worktrees', work));
    const posting = heldOf(c.d, c.slot) ?? fresh;
    const late = later ? lateOf(c, posting) : undefined;
    const facts = { check: text, ends, late };
    return ctx.use(timedBy(meterOf(c), 'close:trace', traceStep(c, posting, facts)));
  });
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
    const stopped = await ctx.use(sessionEnded(c.d, c.slot, fresh));
    const lines = await ctx.use(planRefreshLines(c.d, held.run));
    const { ending } = c;
    const traced = { ...c, ending: { ...ending, extra: [...ending.extra, ...lines] } };
    const usage = await ctx.use(endsThenTrace(traced, { fresh, stopped, text }));
    const settled = heldOf(c.d, c.slot) ?? fresh;
    return continues(c) ? ctx.use(continued(c, settled)) : ctx.use(finished(c, settled, usage));
  });
}
