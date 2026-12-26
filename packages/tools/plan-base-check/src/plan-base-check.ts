import { causeOf, op, panic, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { mapIoError, readText } from '@better-effect/tools-io';
import { ghCallWithRetry } from '@better-effect/tools-pick';
import { driftOf, hunksOf } from './drift.ts';
import type { Drift } from './drift.ts';
import { planMeasures } from './plan-measures.ts';
import { anchorsOf, listingOf, readBase } from './plan.ts';
import {
  changedPaths,
  changingPullRequest,
  diffSince,
  generatedAmong,
  hasMain,
  isCommit,
  isInsideRepository,
  isOnMain,
  lineCountAt,
  MAIN_REF,
  PlanBaseError,
  trackedOnMain,
} from './repository.ts';

export const EXIT_PASS = 0;
export const EXIT_FAILURE = 1;
export const EXIT_USAGE = 2;
export const LINE_PREFIX = 'plan-base-check:';
export const DEFAULT_REPOSITORY = 'better-effect/effect';
export const SHORT_SHA_LENGTH = 8;
export const USAGE =
  'usage: plan-base-check --guide <path> (--file <path> | --issue <n>) [--repo <owner/name>] [--cwd <dir>] [--measures <note|off>] [--decisions <path>] [--workspace <path>] [--allow <path>]';
export const FIX_LINE =
  'Fix: read each file on origin/main, update its block in the plan, then set "Base:" to the new sha.';
export const NO_BASE_LINE = `${LINE_PREFIX} the plan has no "Base:" line.`;
export const ADD_BASE_FIX =
  'Fix: add a line "Base: <sha>" with the output of: git rev-parse origin/main';
export const UNKNOWN_BASE_FIX =
  'Fix: set "Base:" to a sha on origin/main, for example the output of: git rev-parse origin/main';
const OPTION_NAMES: readonly string[] = Object.freeze([
  '--file',
  '--issue',
  '--repo',
  '--cwd',
  '--guide',
  '--measures',
  '--decisions',
  '--workspace',
  '--allow',
]);
const MEASURE_MODES: readonly string[] = Object.freeze(['note', 'off']);
const ISSUE_NUMBER: Readonly<RegExp> = Object.freeze(/^[1-9]\d*$/);

export type PlanInput =
  | { readonly kind: 'file'; readonly path: string }
  | { readonly kind: 'issue'; readonly number: number; readonly repository: string };

export interface Options {
  readonly input: PlanInput;
  readonly cwd: string;
  readonly guide: string;
  readonly measures: boolean;
  readonly decisions: string | undefined;
  readonly workspace: string | undefined;
  readonly allow: string | undefined;
}

export interface Outcome {
  readonly code: number;
  readonly lines: readonly string[];
}

export type PlanSource = (options: Options) => Op<string, PlanBaseError>;

function fileSource(path: string): Op<string, PlanBaseError> {
  return op<{ errors: PlanBaseError }>('file-source')(async (ctx) => {
    const read = mapIoError(
      readText(path),
      (error) =>
        new PlanBaseError({ message: `cannot read ${path}: ${error.message}`, cause: error }),
    );
    if (read.kind === 'ok') return Promise.resolve(read.value);
    return read.kind === 'failure' ? ctx.fail(read.error) : panic(read.defect);
  });
}

function issueSource(number: number, repository: string): Op<string, PlanBaseError> {
  return op<{ errors: PlanBaseError }>('issue-source')(async (ctx) => {
    const body = await ctx.use(
      settle(
        ghCallWithRetry([
          'issue',
          'view',
          String(number),
          '-R',
          repository,
          '--json',
          'body',
          '-q',
          '.body',
        ]),
      ),
    );
    if (body.kind === 'ok') return body.value;
    if (body.kind !== 'failure') return panic(causeOf(body));
    return ctx.fail(
      new PlanBaseError({
        message: `cannot read issue ${String(number)}: ${body.error.message}`,
        cause: body.error,
      }),
    );
  });
}

export const SOURCE: PlanSource = (options) =>
  options.input.kind === 'file'
    ? fileSource(options.input.path)
    : issueSource(options.input.number, options.input.repository);

function inputOf(values: ReadonlyMap<string, string>): PlanInput | undefined {
  const file = values.get('--file');
  const issue = values.get('--issue');
  if ((file === undefined) === (issue === undefined)) return undefined;
  if (file !== undefined) return { kind: 'file', path: file };
  if (issue === undefined || !ISSUE_NUMBER.test(issue)) return undefined;
  const repository = values.get('--repo') ?? DEFAULT_REPOSITORY;
  return { kind: 'issue', number: Number(issue), repository };
}

function optionsOf(values: ReadonlyMap<string, string>): Options | undefined {
  const input = inputOf(values);
  const guide = values.get('--guide') ?? '';
  const mode = values.get('--measures') ?? 'off';
  if (input === undefined || guide === '' || !MEASURE_MODES.includes(mode)) return undefined;
  return {
    input,
    guide,
    cwd: values.get('--cwd') ?? process.cwd(),
    measures: mode === 'note',
    decisions: values.get('--decisions'),
    workspace: values.get('--workspace'),
    allow: values.get('--allow'),
  };
}

export function parseOptions(args: readonly string[]): Options | undefined {
  const values = new Map<string, string>();
  for (let index = 0; index < args.length; index += 2) {
    const name = args[index];
    const value = args[index + 1];
    if (name === undefined || value === undefined || !OPTION_NAMES.includes(name)) return undefined;
    values.set(name, value);
  }
  return optionsOf(values);
}

function failure(lines: readonly string[]): Outcome {
  return { code: EXIT_FAILURE, lines };
}

function countWord(count: number): string {
  return count === 1 ? 'file' : 'files';
}

interface Change {
  readonly path: string;
  readonly drift: Drift;
}

function changeOf(cwd: string, text: string, base: string, onMain: boolean, path: string): Change {
  const anchors = anchorsOf(text, path);
  const count = anchors.length === 0 ? 0 : lineCountAt(cwd, base, path);
  const real = anchors.every(({ last }) => last <= count) ? anchors : [];
  const hunks = real.length === 0 ? [] : hunksOf(diffSince(cwd, base, path));
  return { path, drift: driftOf(real, hunks, onMain) };
}

function changedLine({ path, drift }: Change, pullRequest: number | undefined): string {
  const lines = drift.kind === 'text-changed' ? drift.lines : [];
  const what = [
    ...(pullRequest === undefined ? [] : [`changed in #${String(pullRequest)}`]),
    ...(drift.kind === 'gone' ? ['gone from main'] : []),
    ...(lines.length === 0 ? [] : [`other text at line ${lines.join(', ')}`]),
  ];
  return what.length === 0 ? `  ${path}` : `  ${path} (${what.join(', ')})`;
}

function heldNotes({ path, drift }: Change): readonly string[] {
  if (drift.kind !== 'anchors-hold') return [];
  return drift.moved.length === 0
    ? [`note: ${path} changed, and each line that the plan names is the same.`]
    : drift.moved.map((line) => `note: ${line}.`);
}

interface Changes {
  readonly failing: readonly Change[];
  readonly notes: readonly string[];
}

function changesOf(cwd: string, text: string, base: string, changed: readonly string[]): Changes {
  const tracked = trackedOnMain(cwd);
  const { listed, cited } = listingOf(text, changed, new Set([...tracked, ...changed]));
  const generated = generatedAmong(cwd, [...listed, ...cited]);
  const made = (path: string): Change => changeOf(cwd, text, base, tracked.has(path), path);
  const hand = (path: string): boolean => !generated.has(path);
  const first = listed.filter((path) => hand(path)).map((path) => made(path));
  const second = cited.filter((path) => hand(path)).map((path) => made(path));
  const isOnlyCited = ({ drift }: Change): boolean =>
    drift.kind === 'text-changed' && drift.lines.length === 0;
  const all = [...first, ...second.filter((change) => !isOnlyCited(change))];
  return {
    failing: all.filter(({ drift }) => drift.kind !== 'anchors-hold'),
    notes: [
      ...all.flatMap((change) => heldNotes(change)),
      ...second
        .filter((change) => isOnlyCited(change))
        .map(({ path }) => `note: ${path} changed, and the plan only cites it.`),
      ...[...generated].toSorted().map((path) => `note: ${path} changed, and it is generated.`),
    ],
  };
}

interface Checked {
  readonly cwd: string;
  readonly text: string;
  readonly guide: string;
  readonly base: string;
}

function verdictOf(checked: Checked, changed: readonly string[]): Op<Outcome> {
  return op('base-verdict')(async (ctx) => {
    const { cwd, text, guide, base } = checked;
    const shortBase = base.slice(0, SHORT_SHA_LENGTH);
    const { failing, notes } = changesOf(cwd, text, base, changed);
    if (failing.length === 0) {
      const how = notes.length === 0 ? '' : ' in a way that the plan must follow';
      return {
        code: EXIT_PASS,
        lines: [
          `${LINE_PREFIX} no listed file changed on main${how} since the plan base ${shortBase}.`,
          ...notes,
        ],
      };
    }
    const details: string[] = [];
    for (const change of failing) {
      const pullRequest = await ctx.use(changingPullRequest(cwd, base, change.path));
      details.push(changedLine(change, pullRequest));
    }
    return failure([
      `${LINE_PREFIX} ${String(failing.length)} listed ${countWord(failing.length)} changed on main since the plan base ${shortBase}.`,
      FIX_LINE,
      ...details,
      ...notes,
      `Guide: ${guide}`,
    ]);
  });
}

function checkBase(cwd: string, text: string, guide: string): Op<Outcome> {
  return op('check-base')(async (ctx) => {
    if (!(await ctx.use(isInsideRepository(cwd)))) {
      return failure([`${LINE_PREFIX} ${cwd} is not a git repository.`]);
    }
    if (!(await ctx.use(hasMain(cwd)))) {
      return failure([`${LINE_PREFIX} there is no ${MAIN_REF} ref. Fix: run git fetch origin.`]);
    }
    const base = readBase(text);
    if (base === undefined) return failure([NO_BASE_LINE, ADD_BASE_FIX, `Guide: ${guide}`]);
    if (!(await ctx.use(isCommit(cwd, base))) || !(await ctx.use(isOnMain(cwd, base)))) {
      return failure([
        `${LINE_PREFIX} "Base:" names ${base}, which is not a commit on ${MAIN_REF}.`,
        UNKNOWN_BASE_FIX,
        `Guide: ${guide}`,
      ]);
    }
    const changed = await ctx.use(settle(changedPaths(cwd, base)));
    if (changed.kind === 'failure') return failure([`${LINE_PREFIX} ${changed.error.message}.`]);
    if (changed.kind !== 'ok') return panic(causeOf(changed));
    return ctx.use(verdictOf({ cwd, text, guide, base }, changed.value));
  });
}

function issueOfInput(input: PlanInput): number | undefined {
  return input.kind === 'issue' ? input.number : undefined;
}

function checkPlan(options: Options, text: string): Op<Outcome> {
  return op('check-plan')(async (ctx) => {
    const outcome = await ctx.use(checkBase(options.cwd, text, options.guide));
    if (!options.measures) return outcome;
    const found = await ctx.use(
      planMeasures(text, { ...options, issue: issueOfInput(options.input) }),
    );
    return { code: outcome.code, lines: [...outcome.lines, ...found] };
  });
}

export function planBaseCheck(args: readonly string[], source: PlanSource = SOURCE): Op<Outcome> {
  return op('plan-base-check')(async (ctx) => {
    const options = parseOptions(args);
    if (options === undefined) return { code: EXIT_USAGE, lines: [USAGE] };
    const text = await ctx.use(settle(source(options)));
    if (text.kind === 'failure') return failure([`${LINE_PREFIX} ${text.error.message}.`]);
    if (text.kind !== 'ok') return panic(causeOf(text));
    return ctx.use(checkPlan(options, text.value));
  });
}
