import { createHash } from 'node:crypto';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { ResultFile, StateError, WorkOrder } from '@better-effect/zf-model';
import { repairedOnly, repairedPaths } from '@better-effect/zf-worktrees';
import { STAGES, WORKFLOWS, isWorkflow, allowedTarget } from '@better-effect/tools-pick';
import { EVIDENCE_EFFECTS } from '@better-effect/zf-work-order';
import { dirtyHandoff } from './finish-clean.ts';
import { GO } from './finish-stage.ts';
import type { ActInput, Stage } from './finish-stage.ts';
import type { Held, Step } from './finish-common.ts';
import {
  DIRTY_TEXT,
  REPAIRED_TEXT,
  editProposal,
  formattedHandoff,
  strayEdits,
} from './proposal-edit.ts';
import { formatOthers, patchedPaths } from './proposal-format.ts';
import {
  commitRecorded,
  headProblem,
  retry,
  stop,
  stoppedByPerson,
  unsafeSegment,
} from './proposal-common.ts';
import type { Change } from './proposal-common.ts';

function partProblem(part: string, seen: Set<string>): string | undefined {
  const lines = part.split('\n');
  const file = /^a\/([a-zA-Z0-9_@./+[\]()-]+) b\/\1$/u.exec(lines.shift() ?? '')?.[1];
  if (file === undefined || file.split('/').some(unsafeSegment) || seen.has(file))
    return 'Unsafe or repeated patch path.';
  seen.add(file);
  return hunkProblem(lines, file);
}
function hunkProblem(lines: string[], file: string): string | undefined {
  const add = lines[0] === 'new file mode 100644';
  const remove = lines[0] === 'deleted file mode 100644';
  if (add || remove) lines.shift();
  if (/^index [0-9a-f]+\.\.[0-9a-f]+(?: 100644)?$/u.test(lines[0] ?? '')) lines.shift();
  const invalidHeader = () =>
    lines.shift() !== `--- ${add ? '/dev/null' : `a/${file}`}` ||
    lines.shift() !== `+++ ${remove ? '/dev/null' : `b/${file}`}` ||
    !(lines[0]?.startsWith('@@ ') ?? false);
  if (invalidHeader()) return 'Only regular text edits, additions and deletions are supported.';
  lines.pop();
  if (
    lines.some((l) => !/^([ +-]|@@ |\\ No newline at end of file)/u.test(l) || l.startsWith('--- '))
  )
    return 'Unexpected patch header or malformed hunk.';
  return undefined;
}
function patchShapeProblem(patch: string): string | undefined {
  if (!patch.endsWith('\n') || patch.includes('\0') || Buffer.byteLength(patch) > 262144)
    return 'Send a text diff ending in a newline, at most 256 KiB.';
  const parts = patch.split(/^diff --git /mu);
  if (parts.shift() !== '' || parts.length === 0 || parts.length > 100)
    return 'Use git unified diff format with at most 100 files.';
  const seen = new Set<string>();
  for (const part of parts) {
    const problem = partProblem(part, seen);
    if (problem !== undefined) return problem;
  }
  return undefined;
}
export function patchProblem(change: Change): string | undefined {
  return headProblem(change) ?? patchShapeProblem(change.patch ?? '');
}

export function reviewProblem(order: WorkOrder, result: ResultFile): string | undefined {
  if (!order.workflow) return undefined;
  const { name } = order.workflow;
  if (!isWorkflow(name)) return 'Unknown workflow.';
  const flow = WORKFLOWS[name];
  if (!flow.stages.includes(order.state)) return 'Stage outside the assigned workflow.';
  const checkEffect = (effect: ResultFile['effects'][number]): string | undefined => {
    if (effect.kind === 'swap-state-label') {
      if (!allowedTarget(name, order.state, effect.row, effect.to))
        return 'Test review is required. Request a revised plan if it omits tests.';
      if (order.state === 'red' && effect.row === 'tests-approve' && order.facts.frozenSha == null)
        return 'No reviewed test revision. Submit the tests for review.';
    }
    if (EVIDENCE_EFFECTS.includes(effect.kind) && (result.verification?.trim() ?? '') === '')
      return `Describe the evidence in verification. ${flow.proof}`;
    return undefined;
  };
  for (const effect of result.effects) {
    const reason = checkEffect(effect);
    if (reason !== undefined) return reason;
  }
  return undefined;
}

function codeStage(state: string): boolean {
  return STAGES[state]?.code === true;
}
export const proposal: Stage = (a, held) =>
  op<{ errors: StateError }>('director-proposal')(async (ctx) => {
    const { order, result } = a;
    if (a.r.from !== 'result') return GO;
    const { run } = held;
    const change = result.change;
    if (!order.workflow) return change ? stop('patch-without-workflow') : GO;
    const coding = codeStage(order.state);
    const work = run.worktree;
    const target = order.worktree;
    if (!coding && !change) return GO;

    if (!validTree(coding, work, target, run, order) || !work || !target)
      return stop('invalid-patch-worktree');
    return ctx.use(checkRevision(a, held, work.path, target.baseSha));
  });
function validTree(
  coding: boolean,
  work: Held['run']['worktree'],
  target: WorkOrder['worktree'],
  run: Held['run'],
  order: WorkOrder,
): boolean {
  return (
    coding &&
    work !== null &&
    !work.scratch &&
    target !== null &&
    work.path === target.path &&
    run.state === order.state &&
    order.runId === run.runId
  );
}
type Verdict = 'clean' | 'follow-up' | 'repaired' | 'stop';
function dirtyVerdict(
  change: Change | undefined,
  lines: readonly string[],
  push: boolean,
): Verdict {
  if (lines.length === 0) return 'clean';
  if (repairedOnly(lines)) return !change && push ? 'repaired' : 'clean';
  if (!change) return 'follow-up';
  return change.patch === undefined ? 'clean' : 'stop';
}
function checkRevision(a: ActInput, held: Held, path: string, base: string): Op<Step, StateError> {
  return op<{ errors: StateError }>('check-revision')(async (inner) => {
    const { d, result } = a;
    const { run } = held;
    const slot = held.slot.slot;
    const change = result.change;
    const moving = () =>
      !dirtyHandoff(result.effects) &&
      result.effects.some((e) => e.kind === 'push' || e.kind === 'swap-state-label');
    if (!change && !moving()) return inner.use(strayEdits(a, held, path));
    if (d.stopped(slot)) return stoppedByPerson();
    const head = await inner.use(attempt(d.git.head(path)));
    const status = await inner.use(attempt(d.git.status(path)));
    if (head.kind !== 'ok' || status.kind !== 'ok') return stop('patch-requires-clean-worktree');
    const pushing = result.effects.some((e) => e.kind === 'push');
    const verdict = dirtyVerdict(change, status.value, pushing);
    if (verdict === 'follow-up') return inner.use(retry(a, held, DIRTY_TEXT));
    if (verdict === 'repaired') return inner.use(retry(a, held, REPAIRED_TEXT));
    if (verdict === 'stop') return stop('patch-requires-clean-worktree');
    const expected = () => run.proposal?.head ?? run.mainMerge ?? base;
    if (head.value !== expected()) return stop('worktree-changed-outside-director');

    return inner.use(handoff(a, held, path, head.value));
  });
}
function handoff(a: ActInput, held: Held, path: string, head: string): Op<Step, StateError> {
  return op<{ errors: StateError }>('check-handoff')(async (inner) => {
    const { run } = held;
    const { result } = a;
    const { change } = result;
    if (!change) {
      if (
        run.proposal &&
        (!run.proposal.verified || !result.effects.some((e) => e.kind === 'push'))
      )
        return inner.use(
          retry(
            a,
            held,
            'A proposed patch must pass director checks and include a push before handoff.',
          ),
        );
      const first = run.proposal === undefined && run.effectsDone === 0;
      const pushing = result.effects.some((e) => e.kind === 'push');
      return first && pushing ? inner.use(formattedHandoff(a, held, path)) : GO;
    }

    return inner.use(checkProposal(a, held, path, head, change));
  });
}
export function nextChangeProblem(
  receipt: Held['run']['proposal'],
  change: Pick<Change, 'base'>,
  limit: number,
): string | undefined {
  if (receipt?.verified !== true) return undefined;
  const { head, commits = 1 } = receipt;
  const verified = `The director already verified ${head}.`;
  if (commits >= limit)
    return `${verified} One run holds at most ${String(limit)} commits. Restore the files that you changed after it, and send the handoff with the push effect.`;
  return change.base === head
    ? undefined
    : `${verified} Send the handoff with the push effect. For one more commit, send \`change\` with this head as \`base\`.`;
}
function checkProposal(
  a: ActInput,
  held: Held,
  path: string,
  head: string,
  change: Change,
): Op<Step, StateError> {
  return op<{ errors: StateError }>('check-proposal')(async (inner) => {
    const { run } = held;
    const refusal = nextChangeProblem(run.proposal, change, a.d.rounds.inputRounds);
    if (refusal !== undefined) return inner.use(retry(a, held, refusal));
    if (run.effectsDone !== 0 || run.gateRounds >= a.d.rounds.gateRounds)
      return stop('patch-round-limit');
    const { patch } = change;
    if (patch === undefined) return inner.use(editProposal(a, held, { path, head, change }));
    return inner.use(patchProposal(a, held, { path, head, change, patch }));
  });
}
function patchProposal(
  a: ActInput,
  held: Held,
  input: {
    readonly path: string;
    readonly head: string;
    readonly change: Change;
    readonly patch: string;
  },
): Op<Step, StateError> {
  return op<{ errors: StateError }>('patch-proposal')(async (inner) => {
    const { run } = held;
    const { path, head, change, patch } = input;
    const digest = createHash('sha256').update(patch).digest('hex');
    const invalid = patchProblem(change);
    if (invalid !== undefined) return inner.use(retry(a, held, invalid));
    if (change.base !== head) {
      if (run.proposal?.base === change.base && run.proposal.digest === digest) return GO;
      return inner.use(retry(a, held, `Stale patch. Read the updated files and use base ${head}`));
    }

    return inner.use(commitProposal(a, held, { path, head, change, patch, digest }));
  });
}
function commitProposal(
  a: ActInput,
  held: Held,
  input: {
    readonly path: string;
    readonly head: string;
    readonly change: Change;
    readonly patch: string;
    readonly digest: string;
  },
): Op<Step, StateError> {
  return op<{ errors: StateError }>('commit-proposal')(async (inner) => {
    const { path, head, change, patch, digest } = input;
    const applied = await inner.use(attempt(a.d.git.applyPatch(path, patch)));
    if (applied.kind !== 'ok')
      return inner.use(
        retry(
          a,
          held,
          `The diff did not apply cleanly. Check the context and whitespace against ${head}`,
        ),
      );
    const status = await inner.use(attempt(a.d.git.status(path)));
    if (status.kind !== 'ok') return stop('director-commit-failed');
    const patched = patchedPaths(patch);
    const others = await inner.use(formatOthers(a, held, { path, patched }));
    if (others === undefined) return stop('director-commit-failed');
    const extra = [...new Set([...repairedPaths(status.value), ...others])];
    if (extra.length > 0) {
      const staged = await inner.use(attempt(a.d.git.stagePaths(path, extra)));
      if (staged.kind !== 'ok') return stop('director-commit-failed');
    }
    return inner.use(commitRecorded(a, held, { path, head, change, digestOf: () => digest }));
  });
}
