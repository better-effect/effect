import { causeOf, op, panic, settle, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  EXIT_FAILURE,
  EXIT_PASS,
  EXIT_USAGE,
  parseOptions,
  readBase,
  SOURCE,
} from '@better-effect/tools-plan-base-check';
import type { Options, Outcome, PlanSource } from '@better-effect/tools-plan-base-check';
import {
  criteria,
  fileBlocks,
  missingLines,
  missingWords,
  outsideFences,
  placeholderLines,
} from './parse.ts';
import type { PlanLine, PlanProblem } from './parse.ts';
import { checkFiles, checkTests, withoutRedBlock } from './planned-tests.ts';

export const LINE_PREFIX = 'plan-shape:';
export const USAGE =
  'usage: plan-shape --guide <path> --block-guide <path> (--file <path> | --issue <n>) [--repo <owner/name>] [--require form|files|tests]';

const MAX_ARGS = 64;
const QUOTE_LENGTH = 80;
const BLOCK_GUIDE_OPTION = '--block-guide';
const REQUIRE_OPTION = '--require';
const REQUIREMENTS: readonly Requirement[] = Object.freeze(['form', 'files', 'tests'] as const);
const NO_BASE: PlanProblem = Object.freeze({
  line: 0,
  guide: 'plan',
  message: Object.freeze([
    `${LINE_PREFIX} the plan has no "Base:" line.`,
    'Fix: add a line "Base: <sha>" with the output of: git rev-parse origin/main',
  ]),
});
const HINTS: readonly (readonly [string, string])[] = Object.freeze([
  Object.freeze(['Who', 'RED or GREEN, and the reviewer.'] as const),
  Object.freeze(['What', 'the exports, test cases or edits, with names and signatures.'] as const),
  Object.freeze(['Where', 'the package, the build project and the allowed imports.'] as const),
  Object.freeze(['When', 'RED commit, before RED READY.'] as const),
  Object.freeze(['Why', 'the acceptance criterion or decision that needs this file.'] as const),
  Object.freeze(['How', 'numbered steps and the command that checks the file.'] as const),
]);

export type Requirement = 'form' | 'files' | 'tests';

interface Request {
  readonly options: Options;
  readonly blockGuide: string;
  readonly require: Requirement | undefined;
}

function quoted(text: string): string {
  return text.length > QUOTE_LENGTH ? `${text.slice(0, QUOTE_LENGTH)}...` : text;
}

function missingText(names: readonly string[]): string {
  const items = names.map((name) => `no "${name}"`);
  return [items.slice(0, -1).join(', '), ...items.slice(-1)]
    .filter((part) => part !== '')
    .join(' and ');
}

function blockProblems(lines: readonly PlanLine[]): readonly PlanProblem[] {
  return fileBlocks(lines).flatMap((block): readonly PlanProblem[] => {
    const missing = missingLines(block);
    if (missing.length === 0) return [];
    const hints = HINTS.filter(([label]) => missing.includes(label));
    const message = [
      `${LINE_PREFIX} the block for ${block.name} has ${missingText(missing)} line.`,
      'Fix: add the missing lines.',
      ...hints.map(([label, hint]) => `  - ${label}: ${hint}`),
    ];
    return [{ line: block.line, guide: 'block', message }];
  });
}

function criterionProblems(lines: readonly PlanLine[]): readonly PlanProblem[] {
  return criteria(lines).flatMap((criterion): readonly PlanProblem[] => {
    const missing = missingWords(criterion);
    if (missing.length === 0) return [];
    const message = [
      `${LINE_PREFIX} the criterion "${quoted(criterion.text)}" has ${missingText(missing)}.`,
      'Fix: write the criterion as: Given <state>, when <action>, then <result>.',
    ];
    return [{ line: criterion.line, guide: 'plan', message }];
  });
}

function placeholderProblems(lines: readonly PlanLine[]): readonly PlanProblem[] {
  return placeholderLines(lines).map((line): PlanProblem => ({
    line: line.number,
    guide: 'plan',
    message: [
      `${LINE_PREFIX} line ${String(line.number)} holds a template placeholder: "${quoted(line.text)}".`,
      'Fix: replace the placeholder with the content, or delete the line.',
    ],
  }));
}

function requiredProblems(text: string, require: Requirement | undefined): readonly PlanProblem[] {
  switch (require) {
    case undefined:
    case 'form':
      return [];
    case 'files':
      return checkFiles(text, LINE_PREFIX);
    case 'tests':
      return [...checkFiles(text, LINE_PREFIX), ...checkTests(text, LINE_PREFIX)];
    default:
      return require satisfies never;
  }
}

export function checkPlan(text: string, require?: Requirement): readonly PlanProblem[] {
  const lines = outsideFences(require === undefined ? text : withoutRedBlock(text));
  const problems = [
    ...blockProblems(lines),
    ...criterionProblems(lines),
    ...placeholderProblems(lines),
  ].toSorted((left, right) => left.line - right.line);
  const base = readBase(lines.map((line) => line.text).join('\n'));
  return [
    ...(base === undefined ? [NO_BASE] : []),
    ...problems,
    ...requiredProblems(text, require),
  ];
}

function counted(count: number, one: string, many: string): string {
  return `${String(count)} ${count === 1 ? one : many}`;
}

function passLine(text: string): string {
  const lines = outsideFences(text);
  const blocks = counted(fileBlocks(lines).length, 'file block', 'file blocks');
  const items = counted(criteria(lines).length, 'criterion', 'criteria');
  return `${LINE_PREFIX} the plan is complete (${blocks}, ${items}).`;
}

function report(text: string, { options, blockGuide, require }: Request): Outcome {
  const problems = checkPlan(text, require);
  if (problems.length === 0) return { code: EXIT_PASS, lines: [passLine(text)] };
  const lines = problems.flatMap((problem) => [
    ...problem.message,
    `Guide: ${problem.guide === 'plan' ? options.guide : blockGuide}`,
  ]);
  return { code: EXIT_FAILURE, lines };
}

function copyArgs(args: readonly string[]): readonly string[] | undefined {
  const { length } = args;
  if (!Number.isInteger(length) || length < 0 || length > MAX_ARGS) return undefined;
  const copy: string[] = [];
  for (let index = 0; index < length; index += 1) copy.push(args[index] ?? '');
  return copy;
}

function splitOwnOptions(args: readonly string[]): {
  readonly blockGuide: string | undefined;
  readonly require: string | undefined;
  readonly rest: readonly string[];
} {
  const rest: string[] = [];
  let blockGuide: string | undefined;
  let require: string | undefined;
  for (let index = 0; index < args.length; index += 2) {
    const pair = args.slice(index, index + 2);
    const [name, value] = pair;
    if (name === BLOCK_GUIDE_OPTION && value !== undefined) blockGuide = value;
    else if (name === REQUIRE_OPTION && value !== undefined) require = value;
    else rest.push(...pair);
  }
  return { blockGuide, require, rest };
}

function requestOf(args: readonly string[]): Request | undefined {
  const { blockGuide, require: wanted, rest } = splitOwnOptions(args);
  const require = REQUIREMENTS.find((name) => name === wanted);
  if (require !== wanted) return undefined;
  const options = parseOptions(rest);
  if (options === undefined || blockGuide === undefined || blockGuide === '') return undefined;
  return { options, blockGuide, require };
}

function failure(reason: string): Outcome {
  return { code: EXIT_FAILURE, lines: [`${LINE_PREFIX} ${reason}.`] };
}

export function planShape(args: readonly string[], source: PlanSource = SOURCE): Op<Outcome> {
  return op('plan-shape')(async (ctx) => {
    const copy = settleSync(() => copyArgs(args));
    if (copy.kind !== 'ok' || copy.value === undefined) return failure('cannot read the arguments');
    const request = requestOf(copy.value);
    if (request === undefined) return { code: EXIT_USAGE, lines: [USAGE] };
    const called = settleSync(() => source(request.options));
    if (called.kind !== 'ok') return failure('cannot read the plan source');
    const text = await ctx.use(settle(called.value));
    if (text.kind === 'failure') return failure(text.error.message);
    if (text.kind !== 'ok') return panic(causeOf(text));
    return report(text.value, request);
  });
}
