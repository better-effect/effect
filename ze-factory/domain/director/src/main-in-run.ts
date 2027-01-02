import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { NO_LIMIT, attempt } from '@better-effect/zf-model';
import type { RunRecord, StateError } from '@better-effect/zf-model';
import {
  MAIN_CLEARED_CAUSE,
  MAIN_CONFLICT_PATH,
  refreshMainConflicts,
} from '@better-effect/zf-work-order';
import { touchedByMain } from '@better-effect/zf-gates';
import { MAIN_REF, tryMerge } from '@better-effect/zf-worktrees';
import type { MergeTry } from '@better-effect/zf-worktrees';
import { heldOf, patchRun } from './finish-common.ts';
import type { Held, Step } from './finish-common.ts';
import { gateStateOf } from './finish-gate-input.ts';
import { GO } from './finish-stage.ts';
import { isKnownMark, mergeMarkOf, noteStuck, withMark } from './progress.ts';
import type { ActInput, Stage } from './finish-stage.ts';
import { patchSlot, runFilesOf } from '@better-effect/zf-state';

type Merged = MergeTry | { readonly kind: 'current' };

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
): Op<readonly string[], StateError> {
  return op<{ errors: StateError }>('main-in-run-tree')(async (ctx) => {
    const { path, sha, commits } = input;
    a.d.log.event({
      slot: held.slot.slot,
      runId: held.run.runId,
      event: 'main-merged',
      detail: { path, sha, commits, inRun: true },
    });
    const prepare = a.d.mergedTree;
    if (prepare === undefined) return [];
    const fault = await ctx.use(prepare({ slot: held.slot.slot, path, head: sha }));
    return fault === undefined ? [] : [`The prepare after the merge of main failed: ${fault}`];
  });
}

function specsTouched(a: ActInput, path: string): Op<readonly string[]> {
  return op('main-in-run-specs')(async (ctx) => {
    const { frozenSha } = a.order.facts;
    if (a.d.faults?.testsAfterMain !== true || a.order.state !== 'green' || frozenSha === null) {
      return [];
    }
    const { git, commands } = a.d;
    const { frozenPaths } = commands;
    const ask = { git, cwd: path, frozenSha, main: MAIN_REF, frozenPaths };
    return (await ctx.use(touchedByMain(ask))).map(({ spec }) => spec);
  });
}

function afterChange(a: ActInput, held: Held, path: string): Op<Step, StateError> {
  return op<{ errors: StateError }>('main-in-run-after-change')(async (ctx) => {
    const receipt = held.run.proposal;
    if (receipt === undefined || held.run.mainMerge !== undefined) return GO;
    const conflicted = await ctx.use(a.d.exists(`${held.run.runDir}/${MAIN_CONFLICT_PATH}`));
    const touched = conflicted ? [] : await ctx.use(specsTouched(a, path));
    if (!conflicted && touched.length === 0) return GO;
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
    const faults = await ctx.use(settledTree(a, held, { path, sha, commits }));
    const why = conflicted
      ? 'Your change cleared the conflict with main, and'
      : `Main changed what these frozen specs test: ${touched.join(', ')}. So`;
    return {
      kind: 'go',
      extra: [
        `${why} the director merged main into your worktree in this run. The head is now ${sha}. Use it as \`base\` of the next \`change\`, read a file again before you edit it, and do not end the run for the merge.`,
        ...faults,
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
    const faults = await ctx.use(settledTree(a, held, { path, sha, commits }));
    const now = heldOf(a.d, held.slot.slot) ?? held;
    return ctx.use(
      followedUp(a, now, [
        `The director merged main into your worktree in this run. The head is now ${sha}: use it as \`base\` of the next \`change\`. ${GO_ON}`,
        ...faults,
      ]),
    );
  });
}

function readyToClear(a: ActInput, held: Held, files: readonly string[]): Op<void, StateError> {
  return op<{ errors: StateError }>('main-ready-to-clear')(async (ctx) => {
    const { git } = a.d;
    const context = { git, files: runFilesOf(a.d.files), mergeInRun: true };
    await ctx.use(refreshMainConflicts(context, held.run.runDir, files));
    await ctx.use(
      patchRun(a.d, held.slot.slot, (run) => {
        const { mainMerge, ...rest } = run;
        return mainMerge === undefined ? run : rest;
      }),
    );
  });
}

export type MainForQuestion =
  | { readonly kind: 'merged'; readonly step: Step }
  | { readonly kind: 'conflict'; readonly files: readonly string[] }
  | { readonly kind: 'current' | 'none' };

export function mainForQuestion(
  a: ActInput,
  held: Held,
  path: string,
): Op<MainForQuestion, StateError> {
  return op<{ errors: StateError }>('main-for-question')(async (ctx) => {
    await ctx.use(attempt(a.d.git.fetch('main')));
    const tried = await ctx.use(mergeTried(a, path));
    if (tried.kind === 'conflict') await ctx.use(readyToClear(a, held, tried.files));
    if (tried.kind !== 'merged') return tried;
    const { sha, commits } = tried.merged;
    await ctx.use(patchRun(a.d, held.slot.slot, (run) => mergedRun(run, sha)));
    const faults = await ctx.use(settledTree(a, held, { path, sha, commits }));
    const now = heldOf(a.d, held.slot.slot) ?? held;
    const step = await ctx.use(
      followedUp(a, now, [
        `Your question is not posted: it asks for a merge of main, and the director merged main into your worktree in this run. The head is now ${sha}: use it as \`base\` of the next \`change\`. ${GO_ON} Ask no question about main.`,
        ...faults,
      ]),
    );
    return { kind: 'merged', step };
  });
}

export function wantedTree(a: ActInput, held: Held): string | undefined {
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
