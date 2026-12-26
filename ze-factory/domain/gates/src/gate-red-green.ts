import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import { findingOf, findingsFollowUp } from './gate-findings.ts';
import { changedSpecRuns, timedOf } from './gate-red-proof.ts';
import type { Failed } from './gate-red-proof.ts';
import type { Gate } from './gate-run.ts';
import type { GateCommands, Step } from './gate-types.ts';
import { pathMatcherOf } from './path-patterns.ts';
import { newestProof } from './plan-proof-ref.ts';
import type { PlanProof } from './plan-proof-ref.ts';
import { readPatch } from './proof-patch.ts';

const GATE = 'red-green';
const TRIAL_FOLDER = 'trial';
const TRIAL_MESSAGE = 'test: the RED cases with the planned code';
const MESSAGE_LIMIT = 300;
const SECTION: Readonly<RegExp> = Object.freeze(/^(?=diff --git )/mu);
const SECTION_PATH: Readonly<RegExp> = Object.freeze(/^diff --git "?a\/.*? "?b\/(.+?)"?$/mu);
const EXIT =
  'Compare the case with the plan: its input, its expected value and its setup. Repair a case that is wrong. When the case is right and the plan is wrong, use the plan-gap hand-off with no push. When both are right, say why in the ready marker. This question comes once.';

export function sourcePartOf(patch: string, frozen: (file: string) => boolean): string {
  return patch
    .split(SECTION)
    .filter((section) => {
      const file = SECTION_PATH.exec(section)?.[1];
      return file !== undefined && !frozen(file);
    })
    .join('');
}

function skipped(why: string): Step {
  return { kind: 'ok', notes: [`${GATE}: not run, ${why}`] };
}

function findingFor([failure, repoPath]: Failed): ReturnType<typeof findingOf> {
  const [message = 'no message'] = failure.messages;
  const first = (message.trim().split(/\r?\n/u)[0] ?? '').slice(0, MESSAGE_LIMIT);
  const what = `The RED case ${failure.title ?? '(the file)'} of ${repoPath} fails also with the code of the plan proof: ${first}`;
  return findingOf(what, [], EXIT);
}

function sourceOf(
  proof: PlanProof | undefined,
  commands: Pick<GateCommands, 'frozenPaths'>,
): { readonly patch: string } | { readonly why: string } {
  if (proof === undefined) return { why: 'no plan proof is published for the issue' };
  const read = readPatch(proof.patch);
  if (read.kind === 'refused') return { why: `the plan proof is refused: ${read.why}` };
  const patch = sourcePartOf(proof.patch, pathMatcherOf(commands.frozenPaths));
  return patch === '' ? { why: 'the plan proof changes no source file' } : { patch };
}

function trialIn(g: Gate, worktree: string): Op<Step> {
  return op('gate-red-green-run')(async (ctx) => {
    const { d, env, ownEnv, i } = g;
    const runDir = path.join(i.runDir, TRIAL_FOLDER);
    const ran = await ctx.use(
      changedSpecRuns({ d, env, ownEnv, i: { ...i, worktree, runDir } }, 'red-proof'),
    );
    if (ran.kind !== 'ran') return skipped('the specs did not run with the code of the plan proof');
    const real = ran.failures.filter(([failure]) => timedOf(failure, 'red-proof') === 'none');
    if (real.length > 0) return findingsFollowUp(GATE, real.map(findingFor));
    return ran.failures.length > 0 ? skipped('a spec timed out') : { kind: 'ok' };
  });
}

export function redGreen(g: Gate, head: string): Op<Step> {
  return op('gate-red-green')(async (ctx) => {
    const { trialTree, git } = g.d;
    const { commands, expectedRedFailures, issue, mainClone, state } = g.i;
    if (commands.redGreenTrial !== true || state !== 'red' || !expectedRedFailures) {
      return { kind: 'ok' };
    }
    if (trialTree === undefined) return skipped('this runner makes no scratch tree for it');
    const source = sourceOf(await ctx.use(newestProof({ git, mainClone }, issue)), commands);
    if ('why' in source) return skipped(source.why);
    const { patch } = source;
    const made = await ctx.use(
      attempt(git.treeCommit({ ours: head, patch, message: TRIAL_MESSAGE })),
    );
    if (made.kind === 'failed' || made.value.kind !== 'made') {
      return skipped('the plan proof does not apply on the RED head');
    }
    const { sha } = made.value;
    try {
      const tree = await ctx.use(trialTree.make(sha));
      return tree === undefined
        ? skipped('the scratch tree could not be made')
        : await ctx.use(trialIn(g, tree));
    } finally {
      await ctx.use(trialTree.drop(sha));
    }
  });
}
