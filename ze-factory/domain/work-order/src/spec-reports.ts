import { all } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import type { Marker } from '@better-effect/zf-process-rules';
import { shaBaseOf } from '@better-effect/zf-worktrees';
import type { InputFile } from './inputs.ts';
import { installedScratchOf } from './room-scratch.ts';
import { specProblem } from './run-rules.ts';
import { scratchOf } from './scratch-request.ts';
import type { ScratchContext, ScratchTarget } from './scratch-request.ts';
import { runSpecs } from './spec-run.ts';
import type { SpecRun } from './spec-run.ts';
import { reportOf, UPFRONT_NAMES } from './test-report.ts';

export interface SpecFacts {
  readonly tree: string | undefined;
  readonly changedText: string;
  readonly markers: readonly Marker[];
}
export type SpecReports =
  | { readonly kind: 'stopped' }
  | { readonly kind: 'reports'; readonly files: readonly InputFile[] };

const GREEN_SUBJECT: Readonly<RegExp> = Object.freeze(/^\S+ (?:feat|fix)(?:\([^)]*\))?!?:/u);
const TESTS_SHA: Readonly<RegExp> = Object.freeze(/\bsha=([0-9a-f]{7,40})\b/u);
const NOT_READABLE = 'not readable:';

export function specsOfChanged(text: string): readonly string[] {
  if (text.startsWith(NOT_READABLE)) return [];
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && line.endsWith('.spec.ts') && specProblem(line) === undefined);
}

export function earlierRedSha(
  commits: readonly string[],
  markers: readonly Marker[],
): string | undefined {
  const oldestGreen = commits.findLastIndex((line) => GREEN_SUBJECT.test(line));
  if (oldestGreen < 0) return undefined;
  const before = (sha: string): boolean =>
    commits.some((line, at) => at > oldestGreen && sha.startsWith(line.split(' ')[0] ?? '-'));
  return markers
    .filter((marker) => marker.key === 'tests-ready')
    .toReversed()
    .map((marker) => TESTS_SHA.exec(marker.firstLine)?.[1])
    .find((sha): sha is string => sha !== undefined && before(sha));
}

function earlierRuns(
  context: ScratchContext,
  target: ScratchTarget,
  input: { readonly sha: string; readonly specs: readonly string[] },
): Op<
  { readonly runs: readonly SpecRun[]; readonly why: string | undefined } | undefined,
  StateError
> {
  return op<{ errors: StateError }>('spec-reports-earlier')(async (ctx) => {
    const scratch = await ctx.use(scratchOf(context, target, shaBaseOf(input.sha)));
    if (scratch.stopped) return undefined;
    const path = scratch.info?.path;
    if (path === undefined) {
      return { runs: [], why: scratch.failed[0] ?? 'no scratch worktree' };
    }
    const where = `a scratch worktree \`${path}\` at \`${input.sha}\`, the tests commit of the earlier RED READY`;
    const done = await ctx.use(runSpecs(context, { tree: path, where }, input.specs));
    return done === undefined ? undefined : { runs: done, why: undefined };
  });
}

interface Merged {
  readonly behind: number;
  readonly runs: readonly SpecRun[];
  readonly why: string | undefined;
}

const MERGED_BASE = 'issue-branch-merged-with-main';
const NOT_BEHIND: Merged = Object.freeze({ behind: 0, runs: Object.freeze([]), why: undefined });

type MergedTree =
  | { readonly kind: 'stopped' }
  | { readonly kind: 'none'; readonly why: string }
  | { readonly kind: 'tree'; readonly path: string };

function mergedTree(context: ScratchContext, target: ScratchTarget): Op<MergedTree, StateError> {
  return op<{ errors: StateError }>('spec-reports-merged-tree')(async (ctx) => {
    const made = await ctx.use(scratchOf(context, target, MERGED_BASE));
    const ready =
      made.info === undefined
        ? made
        : await ctx.use(installedScratchOf(context, target, made.info));
    if (ready.stopped) return { kind: 'stopped' };
    const { info } = ready;
    if (info === undefined) return { kind: 'none', why: ready.failed[0] ?? 'no scratch worktree' };
    return info.conflicts.length > 0
      ? { kind: 'none', why: `the merge of main has conflicts in ${info.conflicts.join(', ')}` }
      : { kind: 'tree', path: info.path };
  });
}

function mergedRuns(
  context: ScratchContext,
  target: ScratchTarget,
  specs: readonly string[],
): Op<Merged | undefined, StateError> {
  return op<{ errors: StateError }>('spec-reports-merged')(async (ctx) => {
    if (specs.length === 0 || context.orderSpeed?.upfrontScratch === false) return NOT_BEHIND;
    const range = `origin/${target.branch}..origin/main`;
    const count = await ctx.use(attemptGit(context.git.countCommits(context.mainClone, range)));
    if (!count.ok) return { ...NOT_BEHIND, why: `git cannot count the commits: ${count.detail}` };
    const behind = count.value;
    if (behind === 0) return NOT_BEHIND;
    const tree = await ctx.use(mergedTree(context, target));
    if (tree.kind === 'stopped') return undefined;
    if (tree.kind === 'none') return { behind, runs: [], why: tree.why };
    const where = `a scratch worktree \`${tree.path}\`, the branch merged with \`origin/main\``;
    const runs = await ctx.use(runSpecs(context, { tree: tree.path, where }, specs));
    return runs === undefined ? undefined : { behind, runs, why: undefined };
  });
}

function mergedLines({ behind, why }: Merged): readonly string[] {
  if (behind === 0 && why === undefined) return [];
  const failed =
    why === undefined
      ? ''
      : ` That run did not happen: ${why}. Ask for it with a request \`run-tests\` and the base \`${MERGED_BASE}\`.`;
  const count = behind === 0 ? 'an unknown number of' : String(behind);
  return [
    `The branch is ${count} commits behind \`origin/main\`. The same specs also ran on the branch merged with main.${failed}`,
  ];
}

function headLines(input: {
  readonly merged: Merged;
  readonly specs: readonly string[];
  readonly head: string;
  readonly earlier: string | undefined;
  readonly why: string | undefined;
}): readonly string[] {
  const own =
    input.specs.length === 0
      ? 'The branch changed no spec file, so no spec ran.'
      : `Each spec file that the branch changed against main ran once, in the worktree of your order, at \`${input.head}\`.`;
  const earlier =
    input.earlier === undefined
      ? []
      : [
          `The branch holds GREEN commits of an earlier round. The same specs also ran on the tests commit \`${input.earlier}\` of the earlier RED READY.${input.why === undefined ? '' : ` That run did not happen: ${input.why}.`}`,
        ];
  return [
    own,
    ...mergedLines(input.merged),
    ...earlier,
    'Each section says which commit it ran on.',
  ];
}

interface Own {
  readonly head: string;
  readonly runs: readonly SpecRun[];
  readonly log: readonly string[] | undefined;
}

function ownRuns(
  context: ScratchContext,
  tree: string,
  specs: readonly string[],
): Op<Own | undefined> {
  return op('spec-reports-own')(async (ctx) => {
    const headRead = await ctx.use(attemptGit(context.git.head(tree)));
    const head = headRead.ok ? headRead.value : 'unknown';
    const done = await ctx.use(
      runSpecs(context, { tree, where: `the worktree of your order, at \`${head}\`` }, specs),
    );
    if (done === undefined) return undefined;
    const log = await ctx.use(attemptGit(context.git.log(tree, 'origin/main..HEAD')));
    return { head, runs: done, log: log.ok ? log.value : undefined };
  });
}

interface Later {
  readonly earlier: string | undefined;
  readonly second:
    | { readonly runs: readonly SpecRun[]; readonly why: string | undefined }
    | undefined;
}

function laterRuns(
  context: ScratchContext,
  target: ScratchTarget,
  input: { readonly own: Own; readonly facts: SpecFacts; readonly specs: readonly string[] },
): Op<Later | undefined, StateError> {
  const { own, facts, specs } = input;
  return op<{ errors: StateError }>('spec-reports-later')(async (ctx) => {
    const earlier =
      own.log === undefined || specs.length === 0
        ? undefined
        : earlierRedSha(own.log, facts.markers);
    if (earlier === undefined) return { earlier, second: undefined };
    const second = await ctx.use(earlierRuns(context, target, { sha: earlier, specs }));
    return second === undefined ? undefined : { earlier, second };
  });
}

export function specReports(
  context: ScratchContext,
  target: ScratchTarget,
  facts: SpecFacts,
): Op<SpecReports, StateError> {
  return op<{ errors: StateError }>('spec-reports')(async (ctx) => {
    const specs = specsOfChanged(facts.changedText);
    const { tree } = facts;
    if (tree === undefined) {
      return { kind: 'reports', files: reportOf(UPFRONT_NAMES, ['No worktree: no spec ran.'], []) };
    }
    const { own, merged } = await ctx.use(
      all({ own: ownRuns(context, tree, specs), merged: mergedRuns(context, target, specs) }),
    );
    if (own === undefined || merged === undefined) return { kind: 'stopped' };
    const later = await ctx.use(laterRuns(context, target, { own, facts, specs }));
    if (later === undefined) return { kind: 'stopped' };
    const { earlier, second } = later;
    const lines = headLines({ merged, specs, head: own.head, earlier, why: second?.why });
    return {
      kind: 'reports',
      files: reportOf(UPFRONT_NAMES, lines, [...own.runs, ...merged.runs, ...(second?.runs ?? [])]),
    };
  });
}
