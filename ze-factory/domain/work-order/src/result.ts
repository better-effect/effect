import path from 'node:path';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { parseJson } from '@better-effect/tools-io';
import { RUN_FILES } from '@better-effect/zf-model';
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
import { isResultFile, resultProblems, withDefaultEffects } from './result-schema.ts';

export interface ResultProblem {
  readonly path: string;
  readonly message: string;
}
export type FileFact =
  | { readonly kind: 'ok'; readonly size: number; readonly real: string }
  | { readonly kind: 'missing' };
export type FactReader = (dir: string, relative: string) => Op<FileFact, StateError>;
export interface ResultContext {
  readonly runId: string;
  readonly state: WorkState;
  readonly issue: number;
  readonly vendor: string;
  readonly runDir: string;
  readonly allowed: readonly EffectKind[];
  readonly done: readonly ResultEffect[];
  readonly pickPosted: boolean;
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
export const BODY_MAX = 65_536;
export const MAX_RESULT_ROUNDS = 3;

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

function filesOfEffect(effect: ResultEffect): readonly string[] {
  if ('bodyFile' in effect) return [effect.bodyFile];
  return effect.kind === 'review' ? [effect.file] : [];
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

export function resolvedPathOf(runDir: string, file: string): string {
  return path.resolve(runDir, file);
}

export function filesOf(result: ResultFile, runDir: string): readonly string[] {
  return result.effects.flatMap((effect) =>
    filesOfEffect(effect).map((file) => resolvedPathOf(runDir, file)),
  );
}

function isInside(runDir: string, file: string): boolean {
  return file.startsWith(`${path.resolve(runDir)}${path.sep}`);
}

function filesProblems(result: ResultFile, ctx: ResultContext): readonly ResultProblem[] {
  const problems: ResultProblem[] = [];
  for (const [index, effect] of result.effects.entries()) {
    for (const file of filesOfEffect(effect)) {
      const at = `/effects/${String(index)}/${effect.kind === 'review' ? 'file' : 'bodyFile'}`;
      const resolved = resolvedPathOf(ctx.runDir, file);
      const fact = ctx.facts.get(resolved);
      if (!isInside(ctx.runDir, resolved)) {
        problems.push({ path: at, message: `${file} is outside the run folder` });
      } else if (fact === undefined || fact.kind === 'missing') {
        problems.push({ path: at, message: `${file} does not exist` });
      } else if (!isInside(ctx.runDir, fact.real)) {
        problems.push({ path: at, message: `${file} leaves the run folder by a link` });
      } else if (fact.size === 0 || fact.size > BODY_MAX) {
        problems.push({
          path: at,
          message: `${file} must hold 1 to ${String(BODY_MAX)} bytes, it holds ${String(fact.size)}`,
        });
      }
    }
  }
  return problems;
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
  if (result.change && (ctx.done.length > 0 || !['green', 'red'].includes(ctx.state)))
    problems.push({
      path: '/change',
      message:
        'Only test and implementation authors may propose a patch before publishing effects.',
    });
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

function requestProblems(result: ResultFile): readonly ResultProblem[] {
  const count = (result.requests ?? []).length;
  if (result.change !== undefined) {
    return result.outcome === 'needs-input' && count === 0 && result.effects.length === 0
      ? []
      : [
          {
            path: '/change',
            message: 'A patch goes alone with needs-input, no effects and no other requests.',
          },
        ];
  }
  if (result.outcome === 'needs-input' && count === 0) {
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
        message: `${effect.kind} is not allowed in ${ctx.state}`,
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
    ...filesProblems(result, ctx),
    ...effectListProblems(result, ctx),
    ...referenceProblems(result, ctx),
    ...prefixProblems(result, ctx),
  ];
}

export function decodeResult(value: unknown): ResultFile | undefined {
  return isResultFile(value) ? value : undefined;
}

export function factsViaFolder(files: RunFolderPort): FactReader {
  return (dir, relative) =>
    op<{ errors: StateError }>('result-fact')(async (ctx) => {
      const text = await ctx.use(files.read(dir, relative));
      return text === undefined
        ? { kind: 'missing' }
        : {
            kind: 'ok',
            size: Buffer.byteLength(text, 'utf8'),
            real: resolvedPathOf(dir, relative),
          };
    });
}

export function readResult(
  files: RunFolderPort,
  ctx: Omit<ResultContext, 'facts'>,
  reader: FactReader = factsViaFolder(files),
): Op<ReadResult, StateError> {
  return op<{ errors: StateError }>('read-result')(async (task) => {
    const text = await task.use(files.read(ctx.runDir, RUN_FILES.result));
    if (text === undefined) return { kind: 'missing' };
    const parsed = parseJson(text);
    if (parsed.kind !== 'ok') {
      return { kind: 'invalid', problems: [{ path: '', message: 'the file is not valid JSON' }] };
    }
    const value = withDefaultEffects(parsed.value);
    const schema = schemaProblemsOf(value);
    const result = decodeResult(value);
    if (schema.length > 0 || result === undefined) {
      return { kind: 'invalid', problems: schema };
    }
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
    `Your result file has ${String(problems.length)} problems (round ${String(round)} of ${String(MAX_RESULT_ROUNDS)}). Fix each one and write result.json again:`,
    ...problems.map((problem) => `- ${problem.path}: ${problem.message}`),
  ].join('\n');
}
