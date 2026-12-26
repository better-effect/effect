import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { parseJson } from '@better-effect/tools-io';
import { MAX_INPUT_ROUNDS, RUN_FILES } from '@better-effect/zf-model';
import type {
  EffectKind,
  IssueTarget,
  ResultEffect,
  ResultFile,
  StateError,
  ReleaseReason,
  ResultOutcome,
  WorkState,
} from '@better-effect/zf-model';
import type { RunFolderPort } from '@better-effect/zf-ports';
import { blockedProblems } from './result-blocked.ts';
import {
  RESULT_FILE_MAX,
  factsViaFolder,
  filesOf,
  filesProblems,
  isInside,
  refusalText,
} from './result-files.ts';
import type { FactReader, FileFact } from './result-files.ts';
import { runRequestProblemsOf } from './run-rules.ts';
import { changeBodyProblems, changeScopeProblems, changeShapeProblems } from './result-change.ts';
import { isResultFile, resultProblems, withDefaultEffects, withStepName } from './result-schema.ts';

export interface ResultProblem {
  readonly path: string;
  readonly message: string;
}
export interface ResultContext {
  readonly runId: string;
  readonly state: WorkState;
  readonly issue: number;
  readonly vendor: string;
  readonly runDir: string;
  readonly allowed: readonly EffectKind[];
  readonly done: readonly ResultEffect[];
  readonly pickPosted: boolean;
  readonly planTasks?: boolean;
  readonly settledBase?: string | undefined;
  readonly prefixes?: readonly string[];
  readonly name?: string;
  readonly facts: ReadonlyMap<string, FileFact>;
}
export type ReadResult =
  | { readonly kind: 'ok'; readonly result: ResultFile }
  | { readonly kind: 'invalid'; readonly problems: readonly ResultProblem[] }
  | { readonly kind: 'missing' };

export const RELEASE_PAIRS: Readonly<
  Record<'completed' | 'handed-off' | 'blocked' | 'failed', readonly ReleaseReason[]>
> = Object.freeze({
  completed: Object.freeze<ReleaseReason[]>(['done']),
  'handed-off': Object.freeze<ReleaseReason[]>(['handoff', 'waiting']),
  blocked: Object.freeze<ReleaseReason[]>(['blocked']),
  failed: Object.freeze<ReleaseReason[]>(['stopped']),
});

const NO_EFFECT_OUTCOMES: readonly ResultOutcome[] = Object.freeze([
  'paused',
  'failed',
  'needs-input',
]);
const NO_REASON_OUTCOMES: readonly ResultOutcome[] = Object.freeze(['paused', 'needs-input']);
const CAUSE_OUTCOMES: readonly ResultOutcome[] = Object.freeze(['failed', 'blocked']);

function pointerOf(raw: string): string {
  const at = raw.indexOf(': ');
  const head = at < 0 ? raw : raw.slice(0, at);
  return head.replace(/^#/u, '');
}

function schemaProblemsOf(value: unknown): readonly ResultProblem[] {
  return resultProblems(value).map((raw) => {
    const at = raw.indexOf(': ');
    return { path: pointerOf(raw), message: at < 0 ? raw : raw.slice(at + 2) };
  });
}

function targetsOfEffect(effect: ResultEffect): readonly IssueTarget[] {
  if (effect.kind === 'add-dependency' || effect.kind === 'remove-dependency') {
    return [effect.blocker];
  }
  if (
    effect.kind === 'comment' ||
    effect.kind === 'add-label' ||
    effect.kind === 'remove-label' ||
    effect.kind === 'close-issue'
  ) {
    return effect.issue === undefined ? [] : [effect.issue];
  }
  return [];
}

function releaseProblems(result: ResultFile): readonly ResultProblem[] {
  if (NO_REASON_OUTCOMES.includes(result.outcome)) {
    return result.releaseReason === undefined
      ? []
      : [{ path: '/releaseReason', message: `${result.outcome} releases nothing: leave it out` }];
  }
  const pair = RELEASE_PAIRS[pairKeyOf(result.outcome)];
  if (result.releaseReason === undefined) {
    return [{ path: '/releaseReason', message: `${result.outcome} needs a release reason` }];
  }
  return pair.includes(result.releaseReason)
    ? []
    : [
        {
          path: '/releaseReason',
          message: `${result.outcome} goes with ${pair.join(' or ')}, not ${result.releaseReason}`,
        },
      ];
}

function headProblems(result: ResultFile, ctx: ResultContext): readonly ResultProblem[] {
  const problems: ResultProblem[] = [];
  if (result.runId !== ctx.runId) {
    problems.push({ path: '/runId', message: `must be ${ctx.runId}` });
  }
  problems.push(...releaseProblems(result));
  problems.push(...changeScopeProblems(result, ctx));
  problems.push(...changeBodyProblems(result));
  if (CAUSE_OUTCOMES.includes(result.outcome) && (result.cause ?? '').trim() === '') {
    problems.push({ path: '/cause', message: `${result.outcome} needs a cause` });
  }
  if (result.expectedRedFailures === true && ctx.state !== 'red') {
    problems.push({ path: '/expectedRedFailures', message: 'only a red run can expect failures' });
  }
  return problems;
}

function pairKeyOf(outcome: ResultOutcome): 'completed' | 'handed-off' | 'blocked' | 'failed' {
  switch (outcome) {
    case 'completed':
    case 'handed-off':
    case 'blocked':
    case 'failed':
      return outcome;
    case 'paused':
    case 'needs-input':
      return 'failed';
    default:
      return outcome satisfies never;
  }
}

function isFirstDecide(result: ResultFile, ctx: ResultContext): boolean {
  if (ctx.state !== 'decide' || ctx.pickPosted || result.outcome !== 'needs-input') return false;
  const [first, second] = result.effects;
  return (
    result.effects.length === 2 &&
    first?.kind === 'comment' &&
    first.marker === 'pick' &&
    second?.kind === 'add-label' &&
    second.label === `picked-by:${ctx.vendor}`
  );
}

function noEffectsMessage(result: ResultFile, ctx: ResultContext): string {
  const decideFirst = ctx.state === 'decide' && result.outcome === 'needs-input' && !ctx.pickPosted;
  return decideFirst
    ? 'the first decide result holds exactly the pick comment and the picked-by label'
    : `${result.outcome} carries no effects`;
}

function taskProblems(result: ResultFile, ctx: ResultContext): readonly ResultProblem[] {
  if (result.task === undefined) return [];
  const problem = (message: string): readonly ResultProblem[] => [{ path: '/task', message }];
  if (ctx.planTasks !== true) return problem('this order has no micro tasks: leave task out');
  if (result.outcome !== 'needs-input') return problem('task goes only with needs-input');
  return (result.requests ?? []).length > 0
    ? problem('a result that asks for inputs ends no micro task: leave task out')
    : [];
}

function requestProblems(result: ResultFile): readonly ResultProblem[] {
  const count = (result.requests ?? []).length;
  const own = runRequestProblemsOf(result.requests ?? []);
  if (own.length > 0) return own;
  if (result.change !== undefined) return changeShapeProblems(result, count);
  if (result.outcome === 'needs-input' && count === 0 && result.task === undefined) {
    return [{ path: '/requests', message: 'needs-input names at least one request' }];
  }
  return result.outcome !== 'needs-input' && count > 0
    ? [{ path: '/requests', message: 'requests go only with needs-input' }]
    : [];
}

function stageNameProblems(
  effect: Extract<ResultEffect, { kind: 'swap-state-label' }>,
  index: number,
): readonly ResultProblem[] {
  return (['from', 'to'] as const).flatMap((field) =>
    effect[field].startsWith('stage:')
      ? [
          {
            path: `/effects/${String(index)}/${field}`,
            message: `${field} is the name of the stage without the stage: prefix, for example ${effect[field].slice('stage:'.length)}`,
          },
        ]
      : [],
  );
}

function notAllowedText(kind: EffectKind, state: WorkState): string {
  return kind === 'remove-dependency'
    ? 'remove-dependency is a job action: name the blocker in the body of a question comment'
    : `${kind} is not allowed in ${state}`;
}

function effectListProblems(result: ResultFile, ctx: ResultContext): readonly ResultProblem[] {
  const problems: ResultProblem[] = [...requestProblems(result)];
  const first = isFirstDecide(result, ctx);
  if (NO_EFFECT_OUTCOMES.includes(result.outcome) && result.effects.length > 0 && !first) {
    problems.push({ path: '/effects', message: noEffectsMessage(result, ctx) });
  }
  for (const [index, effect] of result.effects.entries()) {
    if (effect.kind === 'swap-state-label') problems.push(...stageNameProblems(effect, index));
    if (!ctx.allowed.includes(effect.kind) && !(first && index < 2)) {
      problems.push({
        path: `/effects/${String(index)}/kind`,
        message: notAllowedText(effect.kind, ctx.state),
      });
    }
  }
  return problems;
}

function writtenIssuesOf(effect: ResultEffect): readonly IssueTarget[] {
  return effect.kind === 'add-dependency' || effect.kind === 'remove-dependency'
    ? []
    : targetsOfEffect(effect);
}

function foreignTargetProblems(
  effect: ResultEffect,
  index: number,
  ctx: ResultContext,
): readonly ResultProblem[] {
  const foreign = writtenIssuesOf(effect).filter(
    (target) => typeof target === 'number' && target !== ctx.issue,
  );
  const parent = effect.kind === 'file-issue' ? effect.parent : undefined;
  return [
    ...foreign.map(() => ({
      path: `/effects/${String(index)}/issue`,
      message: `a result writes only issue #${String(ctx.issue)} or an issue that a file-issue effect of the same list makes`,
    })),
    ...(parent === undefined || parent === ctx.issue
      ? []
      : [
          {
            path: `/effects/${String(index)}/parent`,
            message: `the parent of a new issue is the issue of this run, #${String(ctx.issue)}`,
          },
        ]),
  ];
}

function referenceProblems(result: ResultFile, ctx: ResultContext): readonly ResultProblem[] {
  const problems: ResultProblem[] = [];
  const seen = new Set<string>();
  for (const [index, effect] of result.effects.entries()) {
    problems.push(...foreignTargetProblems(effect, index, ctx));
    for (const target of targetsOfEffect(effect)) {
      if (typeof target !== 'number' && !seen.has(target.fromEffect)) {
        problems.push({
          path: `/effects/${String(index)}`,
          message: `fromEffect ${target.fromEffect} names no earlier file-issue`,
        });
      }
    }
    if (effect.kind === 'file-issue') {
      if (seen.has(effect.id)) {
        problems.push({
          path: `/effects/${String(index)}/id`,
          message: `${effect.id} is used twice`,
        });
      }
      seen.add(effect.id);
    }
  }
  for (const [index, item] of result.trace.read.entries()) {
    if (path.isAbsolute(item) || item.split(/[\\/]/u).includes('..')) {
      problems.push({
        path: `/trace/read/${String(index)}`,
        message: `${item} must be a relative path without ..`,
      });
    }
  }
  return problems;
}

function prefixProblems(result: ResultFile, ctx: ResultContext): readonly ResultProblem[] {
  return ctx.done.flatMap((effect, index) =>
    JSON.stringify(result.effects[index]) === JSON.stringify(effect)
      ? []
      : [
          {
            path: `/effects/${String(index)}`,
            message: `effect ${String(index)} is already done: keep effects 0..${String(ctx.done.length - 1)} unchanged`,
          },
        ],
  );
}

export function checkResult(result: ResultFile, ctx: ResultContext): readonly ResultProblem[] {
  return [
    ...headProblems(result, ctx),
    ...taskProblems(result, ctx),
    ...filesProblems(result, ctx),
    ...effectListProblems(result, ctx),
    ...blockedProblems(result),
    ...referenceProblems(result, ctx),
    ...prefixProblems(result, ctx),
  ];
}

function relativeRead(item: string, prefixes: readonly string[]): string {
  const prefix = prefixes
    .toSorted((a, b) => b.length - a.length)
    .find((each) => each !== '' && item.startsWith(`${each}/`));
  return prefix === undefined ? item : item.slice(prefix.length + 1);
}

function withRelativeReads(result: ResultFile, prefixes: readonly string[]): ResultFile {
  return prefixes.length === 0
    ? result
    : {
        ...result,
        trace: {
          ...result.trace,
          read: result.trace.read.map((item) => relativeRead(item, prefixes)),
        },
      };
}

function sameKind(a: ResultEffect, b: ResultEffect): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'comment' && b.kind === 'comment') return a.marker === b.marker;
  if (a.kind === 'add-label' && b.kind === 'add-label') return a.label === b.label;
  return true;
}

function withDonePrefix(result: ResultFile, done: readonly ResultEffect[]): ResultFile {
  const repeats = done.every((effect, index) => {
    const written = result.effects[index];
    return written !== undefined && sameKind(written, effect);
  });
  return done.length === 0 || repeats
    ? result
    : { ...result, effects: [...done, ...result.effects] };
}

export function decodeResult(value: unknown): ResultFile | undefined {
  return isResultFile(value) ? value : undefined;
}

function nameOf(ctx: { readonly name?: string }): string {
  return ctx.name ?? RUN_FILES.result;
}

export function readResult(
  files: Pick<RunFolderPort, 'readSafe'>,
  ctx: Omit<ResultContext, 'facts'>,
  reader: FactReader = factsViaFolder(files),
): Op<ReadResult, StateError> {
  return op<{ errors: StateError }>('read-result')(async (task) => {
    const read = await task.use(files.readSafe(ctx.runDir, nameOf(ctx), RESULT_FILE_MAX));
    if (read.kind === 'missing') return { kind: 'missing' };
    if (read.kind === 'refused') {
      return {
        kind: 'invalid',
        problems: [{ path: '', message: refusalText(nameOf(ctx), read.why, RESULT_FILE_MAX) }],
      };
    }
    const parsed = parseJson(read.text);
    if (parsed.kind !== 'ok') {
      return { kind: 'invalid', problems: [{ path: '', message: 'the file is not valid JSON' }] };
    }
    const value = withStepName(withDefaultEffects(parsed.value));
    const schema = schemaProblemsOf(value);
    const decoded = decodeResult(value);
    if (schema.length > 0 || decoded === undefined) {
      return { kind: 'invalid', problems: schema };
    }
    const result = withRelativeReads(withDonePrefix(decoded, ctx.done), ctx.prefixes ?? []);
    const facts = new Map<string, FileFact>();
    for (const file of filesOf(result, ctx.runDir)) {
      const inside = isInside(ctx.runDir, file);
      facts.set(
        file,
        inside
          ? await task.use(reader(ctx.runDir, path.relative(ctx.runDir, file)))
          : { kind: 'missing' },
      );
    }
    const problems = checkResult(result, { ...ctx, facts });
    return problems.length === 0 ? { kind: 'ok', result } : { kind: 'invalid', problems };
  });
}

export function problemsText(problems: readonly ResultProblem[], round: number): string {
  return [
    `Your result file has ${String(problems.length)} problems (result round ${String(round)} of ${String(MAX_INPUT_ROUNDS)}). Fix each one and write result.json again:`,
    ...problems.map((problem) => `- ${problem.path}: ${problem.message}`),
  ].join('\n');
}
