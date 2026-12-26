import { causeOf, op, panic, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { mapIoError, readText } from '@better-effect/tools-io';
import { ghCallWithRetry } from '@better-effect/tools-pick';
import { changedLine, changesOf } from './changes.ts';
import { planMeasures } from './plan-measures.ts';
import { readBase } from './plan.ts';
import { planRefresh } from './refresh.ts';
import {
  changedPaths,
  changingPullRequest,
  hasMain,
  isCommit,
  isInsideRepository,
  isOnMain,
  MAIN_REF,
  PlanBaseError,
} from './repository.ts';

export const EXIT_PASS = 0;
export const EXIT_FAILURE = 1;
export const EXIT_USAGE = 2;
export const LINE_PREFIX = 'plan-base-check:';
export const DEFAULT_REPOSITORY = 'better-effect/effect';
export const SHORT_SHA_LENGTH = 8;
export const USAGE =
  'usage: plan-base-check --guide <path> (--file <path> | --issue <n>) [--repo <owner/name>] [--cwd <dir>] [--measures <note|off>] [--decisions <path>] [--workspace <path>] [--refresh <on|off>] [--proof <path>] [--proof-state <applies|broken>]';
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
  '--refresh',
  '--proof',
  '--proof-state',
]);
const MEASURE_MODES: readonly string[] = Object.freeze(['note', 'off']);
const REFRESH_MODES: readonly string[] = Object.freeze(['on', 'off']);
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
  readonly refresh: boolean;
  readonly proof: ProofFile | undefined;
}

export interface ProofFile {
  readonly path: string;
  readonly applies: boolean;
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

type ProofRead =
  | { readonly kind: 'proof'; readonly proof: ProofFile | undefined }
  | { readonly kind: 'invalid' };

function proofOf(values: ReadonlyMap<string, string>): ProofRead {
  const file = values.get('--proof');
  const state = values.get('--proof-state');
  if (file === undefined && state === undefined) return { kind: 'proof', proof: undefined };
  if (file === undefined || (state !== 'applies' && state !== 'broken')) return { kind: 'invalid' };
  return { kind: 'proof', proof: { path: file, applies: state === 'applies' } };
}

function optionsOf(values: ReadonlyMap<string, string>): Options | undefined {
  const input = inputOf(values);
  const guide = values.get('--guide') ?? '';
  const mode = values.get('--measures') ?? 'off';
  const refresh = values.get('--refresh') ?? 'off';
  const read = proofOf(values);
  if (input === undefined || guide === '' || read.kind === 'invalid') return undefined;
  if (!MEASURE_MODES.includes(mode) || !REFRESH_MODES.includes(refresh)) return undefined;
  return {
    input,
    guide,
    cwd: values.get('--cwd') ?? process.cwd(),
    measures: mode === 'note',
    decisions: values.get('--decisions'),
    workspace: values.get('--workspace'),
    refresh: refresh === 'on',
    proof: read.proof,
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
    const { failing, notes } = changesOf({ cwd, text, base, changed });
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

function checkPlan(options: Options, text: string): Op<Outcome> {
  return op('check-plan')(async (ctx) => {
    const outcome = await ctx.use(checkBase(options.cwd, text, options.guide));
    if (!options.measures) return outcome;
    const found = await ctx.use(planMeasures(text, options));
    return { code: outcome.code, lines: [...outcome.lines, ...found] };
  });
}

function refreshed(options: Options, text: string): Op<Outcome> {
  return op('refreshed-plan')(async (ctx) => {
    const { cwd, proof } = options;
    const patch = proof === undefined ? undefined : await ctx.use(settle(fileSource(proof.path)));
    if (patch?.kind === 'failure') return failure([`${LINE_PREFIX} ${patch.error.message}.`]);
    if (patch !== undefined && patch.kind !== 'ok') return panic(causeOf(patch));
    const read =
      proof === undefined || patch === undefined
        ? undefined
        : { patch: patch.value, applies: proof.applies };
    const refresh = await ctx.use(planRefresh({ cwd, text, proof: read }));
    return { code: EXIT_PASS, lines: [JSON.stringify(refresh)] };
  });
}

export function planBaseCheck(args: readonly string[], source: PlanSource = SOURCE): Op<Outcome> {
  return op('plan-base-check')(async (ctx) => {
    const options = parseOptions(args);
    if (options === undefined) return { code: EXIT_USAGE, lines: [USAGE] };
    const text = await ctx.use(settle(source(options)));
    if (text.kind === 'failure') return failure([`${LINE_PREFIX} ${text.error.message}.`]);
    if (text.kind !== 'ok') return panic(causeOf(text));
    if (options.refresh) return ctx.use(refreshed(options, text.value));
    return ctx.use(checkPlan(options, text.value));
  });
}
