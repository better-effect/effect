import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attemptGit } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import type { Marker } from '@better-effect/zf-process-rules';
import { shaBaseOf } from '@better-effect/zf-worktrees';
import type { InputFile } from './inputs.ts';
import { specProblem } from './run-rules.ts';
import { scratchOf } from './scratch-request.ts';
import type { ScratchContext, ScratchTarget } from './scratch-request.ts';
import { runSpec } from './spec-run.ts';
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

function runs(
  context: ScratchContext,
  place: { readonly tree: string; readonly where: string },
  specs: readonly string[],
): Op<readonly SpecRun[] | undefined> {
  return op('spec-reports-runs')(async (ctx) => {
    const done: SpecRun[] = [];
    for (const spec of specs) {
      done.push(await ctx.use(runSpec(context, place, spec)));
      if (context.signal.aborted) return undefined;
    }
    return done;
  });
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
    const done = await ctx.use(runs(context, { tree: path, where }, input.specs));
    return done === undefined ? undefined : { runs: done, why: undefined };
  });
}

function headLines(input: {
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
  return [own, ...earlier, 'Each section says which commit it ran on.'];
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
      runs(context, { tree, where: `the worktree of your order, at \`${head}\`` }, specs),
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
    const own = await ctx.use(ownRuns(context, tree, specs));
    if (own === undefined) return { kind: 'stopped' };
    const later = await ctx.use(laterRuns(context, target, { own, facts, specs }));
    if (later === undefined) return { kind: 'stopped' };
    const { earlier, second } = later;
    const lines = headLines({ specs, head: own.head, earlier, why: second?.why });
    return {
      kind: 'reports',
      files: reportOf(UPFRONT_NAMES, lines, [...own.runs, ...(second?.runs ?? [])]),
    };
  });
}
