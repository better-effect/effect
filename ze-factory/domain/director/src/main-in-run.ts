import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { NO_LIMIT, attempt } from '@better-effect/zf-model';
import type { RunRecord, StateError } from '@better-effect/zf-model';
import { MAIN_CLEARED_CAUSE, MAIN_CONFLICT_PATH } from '@better-effect/zf-work-order';
import { MAIN_REF, RESUMED_FILE, tryMerge } from '@better-effect/zf-worktrees';
import type { MergeTry } from '@better-effect/zf-worktrees';
import { heldOf, patchRun } from './finish-common.ts';
import type { Held, Step } from './finish-common.ts';
import { gateStateOf } from './finish-gate-input.ts';
import { GO } from './finish-stage.ts';
import { mergedOutputs } from './main-in-run-outputs.ts';
import type { MergedOutputs } from './main-in-run-outputs.ts';
import { isKnownMark, mergeMarkOf, noteStuck, withMark } from './progress.ts';
import type { ActInput, Stage } from './finish-stage.ts';
import { patchSlot } from '@better-effect/zf-state';

type Merged = MergeTry | { readonly kind: 'current' };

const CLEARED_TEXT =
  'Your change cleared the conflict with main, and the director merged main into your worktree in this run.';

function mergeTried(a: ActInput, path: string): Op<Merged> {
  return op('main-in-run-merge')(async (ctx) => {
    const { git } = a.d;
    const behind = await ctx.use(attempt(git.countCommits(path, `HEAD..${MAIN_REF}`)));
    if (behind.kind !== 'ok') return { kind: 'none' };
    if (behind.value === 0) return { kind: 'current' };
    return ctx.use(tryMerge(git, { path, base: MAIN_REF, behind: behind.value }));
  });
}

function settledTree(
  a: ActInput,
  held: Held,
  input: { readonly path: string; readonly sha: string; readonly commits: number },
): Op<MergedOutputs, StateError> {
  return op<{ errors: StateError }>('main-in-run-tree')(async (ctx) => {
    const { path, sha, commits } = input;
    a.d.log.event({
      slot: held.slot.slot,
      runId: held.run.runId,
      event: 'main-merged',
      detail: { path, sha, commits, inRun: true },
    });
    const prepare = a.d.mergedTree;
    const fault =
      prepare === undefined
        ? undefined
        : await ctx.use(prepare({ slot: held.slot.slot, path, head: sha }));
    if (fault !== undefined) {
      const line = `The prepare after the merge of main failed: ${fault}`;
      return { kind: 'broken', head: sha, lines: [line] };
    }
    const now = heldOf(a.d, held.slot.slot) ?? held;
    return ctx.use(mergedOutputs(a, now, { path, head: sha }));
  });
}

function resumedMergeHead(a: ActInput, held: Held): string | undefined {
  const { proposal, mainMerge } = held.run;
  if (
    mainMerge === undefined ||
    proposal?.base !== mainMerge ||
    proposal.head !== mainMerge ||
    proposal.verified ||
    a.result.change?.base !== mainMerge ||
    !a.order.inputs.some((item) => item.name === RESUMED_FILE)
  ) {
    return undefined;
  }
  return mainMerge;
}

function retryResumedOutput(
  a: ActInput,
  held: Held,
  path: string,
  head: string,
): Op<Step, StateError> {
  return op<{ errors: StateError }>('main-in-run-resumed-retry')(async (ctx) => {
    const made = await ctx.use(mergedOutputs(a, held, { path, head, fresh: true }));
    if (made.kind === 'ended') return made.step;
    if (made.kind === 'broken') {
      return ctx.use(givenBack(a, held, made, 'The director retried the generated output batch.'));
    }
    return GO;
  });
}

function afterChange(a: ActInput, held: Held, path: string): Op<Step, StateError> {
  const resumeHead = resumedMergeHead(a, held);
  if (resumeHead !== undefined) return retryResumedOutput(a, held, path, resumeHead);
  return op<{ errors: StateError }>('main-in-run-after-change')(async (ctx) => {
    const receipt = held.run.proposal;
    if (receipt === undefined || held.run.mainMerge !== undefined) return GO;
    const conflicted = await ctx.use(a.d.exists(`${held.run.runDir}/${MAIN_CONFLICT_PATH}`));
    if (!conflicted) return GO;
    const tried = await ctx.use(mergeTried(a, path));
    if (tried.kind !== 'merged') return GO;
    const { sha, commits } = tried.merged;
    await ctx.use(
      patchRun(a.d, held.slot.slot, (run) => ({
        ...run,
        mainMerge: sha,
        proposal: { ...receipt, head: sha, verified: false },
      })),
    );
    const settled = await ctx.use(settledTree(a, held, { path, sha, commits }));
    if (settled.kind === 'ended') return settled.step;
    if (settled.kind === 'broken') return ctx.use(givenBack(a, held, settled, CLEARED_TEXT));
    return {
      kind: 'go',
      extra: [
        `${CLEARED_TEXT} The head is now ${settled.head}. Use it as \`base\` of the next \`change\`, read a file again before you edit it, and do not end the run for the merge.`,
        ...settled.lines,
      ],
    };
  });
}

function followedUp(a: ActInput, held: Held, lines: readonly string[]): Op<Step, StateError> {
  return op<{ errors: StateError }>('main-in-run-follow-up')(async (ctx) => {
    const { slot } = held.slot;
    await ctx.use(patchRun(a.d, slot, (run) => ({ ...run, gateRounds: run.gateRounds + 1 })));
    await ctx.use(patchSlot(a.d.state, slot, (record) => ({ ...record, phase: 'running' })));
    const followUp = await ctx.use(
      a.d.followUp({ slot, kind: 'verified', lines, files: [], effectsDone: 0 }),
    );
    return { kind: 'out', value: { kind: 'follow-up', followUp } };
  });
}

const GO_ON =
  'Do not end the run for the merge. Read the files again before you edit them, finish the work of the order, and send the next result. The hand-off needs the push effect as before.';

function mergedRun(run: RunRecord, sha: string): RunRecord {
  const { proposal, ...rest } = run;
  return { ...(proposal === undefined ? run : rest), mainMerge: sha };
}

function againText(head: string): string {
  return `The director committed no generated file. Send \`change\` with \`base\` ${head}: with no edited file the director only runs the generators again. When it answers that you changed no file and names no failure, the files are current.`;
}

function givenBack(
  a: ActInput,
  held: Held,
  settled: Exclude<MergedOutputs, { readonly kind: 'ended' }>,
  said: string,
): Op<Step, StateError> {
  return op<{ errors: StateError }>('main-in-run-given-back')(async (ctx) => {
    const { slot } = held.slot;
    const { kind, head, lines } = settled;
    await ctx.use(patchRun(a.d, slot, (run) => mergedRun(run, head)));
    const now = heldOf(a.d, slot) ?? held;
    const again = kind === 'broken' ? [againText(head)] : [];
    return ctx.use(
      followedUp(a, now, [
        `${said} The head is now ${head}: use it as \`base\` of the next \`change\`. ${GO_ON}`,
        ...lines,
        ...again,
      ]),
    );
  });
}

function barred(a: ActInput, held: Held, mark: string | undefined): boolean {
  if (held.run.gateRounds >= a.d.rounds.gateRounds) return true;
  if (!isKnownMark(held.run, mark)) return false;
  noteStuck(a.d, held.slot.slot, held.run, MAIN_CLEARED_CAUSE);
  return true;
}

function instead(a: ActInput, held: Held, path: string): Op<Step, StateError> {
  return op<{ errors: StateError }>('main-in-run-instead-of-end')(async (ctx) => {
    const receipt = held.run.proposal;
    const head = receipt?.head ?? held.run.mainMerge;
    const mark = a.d.rounds.gateRounds === NO_LIMIT ? mergeMarkOf(held.run) : undefined;
    if (head === undefined || barred(a, held, mark)) return GO;
    const tried = await ctx.use(mergeTried(a, path));
    if (tried.kind === 'current') {
      await ctx.use(patchRun(a.d, held.slot.slot, (run) => withMark(run, mark)));
      return ctx.use(followedUp(a, held, [`Your branch holds main already, at ${head}. ${GO_ON}`]));
    }
    if (tried.kind !== 'merged') return GO;
    const { sha, commits } = tried.merged;
    await ctx.use(patchRun(a.d, held.slot.slot, (run) => withMark(mergedRun(run, sha), mark)));
    const settled = await ctx.use(settledTree(a, held, { path, sha, commits }));
    if (settled.kind === 'ended') return settled.step;
    const said = 'The director merged main into your worktree in this run.';
    return ctx.use(givenBack(a, held, settled, said));
  });
}

function wantedTree(a: ActInput, held: Held): string | undefined {
  const tree = held.run.worktree;
  const wanted =
    a.d.faults?.mergeMainInRun === true &&
    a.r.from === 'result' &&
    gateStateOf(a.order.state) !== undefined &&
    held.run.effectsDone === 0;
  return wanted && tree?.scratch === false ? tree.path : undefined;
}

function endsForMerge(a: ActInput): boolean {
  const { outcome, cause = '' } = a.result;
  return outcome === 'failed' && cause.startsWith(MAIN_CLEARED_CAUSE);
}

export const mainInRun: Stage = (a, held) =>
  op<{ errors: StateError }>('finish-main-in-run')(async (ctx) => {
    const path = wantedTree(a, held);
    if (path === undefined || a.d.stopped(held.slot.slot)) return GO;
    if (a.result.change !== undefined) return ctx.use(afterChange(a, held, path));
    return endsForMerge(a) ? ctx.use(instead(a, held, path)) : GO;
  });
