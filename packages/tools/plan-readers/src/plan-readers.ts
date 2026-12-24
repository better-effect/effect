import path from 'node:path';
import { causeOf, op, panic, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { git, mapIoError, readText } from '@better-effect/tools-io';
import { DEFAULT_REPOSITORY, ghCallWithRetry } from '@better-effect/tools-pick';
import { PlanReadersError } from './errors.ts';
import { parsePlan } from './plan.ts';
import type { Plan } from './plan.ts';
import { findReaders, LINE_PREFIX, renderReport } from './readers.ts';
import type { Reader } from './readers.ts';
import { readRepository } from './repository.ts';
import type { RepositoryIndex } from './repository.ts';

export interface Outcome {
  readonly code: number;
  readonly lines: readonly string[];
}

export interface Sources {
  readonly readText: (path: string) => Op<string, PlanReadersError>;
  readonly trackedPaths: (root: string) => Op<readonly string[], PlanReadersError>;
  readonly issueBody: (number: number) => Op<string, PlanReadersError>;
}

export const EXIT_PASS = 0;
export const EXIT_MISSING = 1;
export const EXIT_USAGE = 2;
export const USAGE =
  'usage: plan-readers --guide <path> (--plan <file> | --issue <n> | --paths <a,b,...>) [--root <dir>]';
export const UNPARSED_FIX = 'Fix: write each path of the heading in full, and close each "{".';
const INPUT_NAMES: readonly string[] = Object.freeze(['--plan', '--issue', '--paths']);
const OPTION_NAMES: readonly string[] = Object.freeze([...INPUT_NAMES, '--guide', '--root']);
const ISSUE_NUMBER: Readonly<RegExp> = Object.freeze(/^[1-9]\d*$/);

type PlanInput =
  | { readonly kind: 'plan'; readonly file: string }
  | { readonly kind: 'issue'; readonly number: number }
  | { readonly kind: 'paths'; readonly paths: readonly string[] };

interface Options {
  readonly input: PlanInput;
  readonly guide: string;
  readonly root: string;
}

function fileText(file: string): Op<string, PlanReadersError> {
  return op<{ errors: PlanReadersError }>('file-text')(async (ctx) => {
    const read = mapIoError(
      readText(file),
      (error) =>
        new PlanReadersError({ message: `cannot read ${file}: ${error.message}`, cause: error }),
    );
    if (read.kind === 'ok') return Promise.resolve(read.value);
    return read.kind === 'failure' ? ctx.fail(read.error) : panic(read.defect);
  });
}

function trackedPaths(root: string): Op<readonly string[], PlanReadersError> {
  return op<{ errors: PlanReadersError }>('tracked-paths')(async (ctx) => {
    const listed = mapIoError(
      git(root, ['ls-files', '-z']),
      (error) => new PlanReadersError({ message: error.message, cause: error }),
    );
    if (listed.kind === 'failure') return ctx.fail(listed.error);
    if (listed.kind !== 'ok') return panic(listed.defect);
    const names = listed.value.toString('utf8').split('\0');
    return Promise.resolve(names.filter((name) => name !== ''));
  });
}

function issueBody(number: number): Op<string, PlanReadersError> {
  return op<{ errors: PlanReadersError }>('issue-body')(async (ctx) => {
    const args = ['issue', 'view', String(number), '-R', DEFAULT_REPOSITORY];
    const body = await ctx.use(settle(ghCallWithRetry([...args, '--json', 'body', '-q', '.body'])));
    if (body.kind === 'ok') return body.value;
    if (body.kind !== 'failure') return panic(causeOf(body));
    return ctx.fail(
      new PlanReadersError({
        message: `cannot read issue ${String(number)}: ${body.error.message}`,
        cause: body.error,
      }),
    );
  });
}

export const SOURCES: Sources = Object.freeze({ readText: fileText, trackedPaths, issueBody });

function inputOf(values: ReadonlyMap<string, string>): PlanInput | undefined {
  if (INPUT_NAMES.filter((name) => values.has(name)).length !== 1) return undefined;
  const file = values.get('--plan');
  if (file !== undefined) return { kind: 'plan', file };
  const issue = values.get('--issue');
  if (issue !== undefined) {
    return ISSUE_NUMBER.test(issue) ? { kind: 'issue', number: Number(issue) } : undefined;
  }
  const paths = (values.get('--paths') ?? '').split(',').filter((entry) => entry !== '');
  return paths.length === 0 ? undefined : { kind: 'paths', paths };
}

function parseOptions(args: readonly string[]): Options | undefined {
  const values = new Map<string, string>();
  for (let index = 0; index < args.length; index += 2) {
    const name = args[index];
    const value = args[index + 1];
    if (name === undefined || value === undefined || !OPTION_NAMES.includes(name)) return undefined;
    values.set(name, value);
  }
  const input = inputOf(values);
  const guide = values.get('--guide');
  if (input === undefined || guide === undefined || guide === '') return undefined;
  return { input, guide, root: values.get('--root') ?? process.cwd() };
}

function covers(entry: string, reader: string): boolean {
  if (entry === reader || path.posix.matchesGlob(reader, entry)) return true;
  return reader.includes('*') && path.posix.matchesGlob(entry, reader);
}

function missingReaders(
  changed: readonly string[],
  plan: Plan,
  index: RepositoryIndex,
): readonly Reader[] {
  const known = [...changed, ...plan.staysGreen];
  return findReaders(changed, index).filter(
    (reader) => !known.some((entry) => covers(entry, reader.path)),
  );
}

function filesText(count: number): string {
  return `${String(count)} changed ${count === 1 ? 'file' : 'files'}`;
}

function unparsedLines(plan: Plan): readonly string[] {
  if (plan.unparsed.length === 0) return [];
  return [...plan.unparsed.map((heading) => `unparsed heading: ${heading}`), UNPARSED_FIX];
}

function reportOf(plan: Plan, index: RepositoryIndex, guide: string): Outcome {
  const changed = plan.listed;
  const unparsed = unparsedLines(plan);
  if (changed.length === 0 && unparsed.length === 0) {
    return { code: EXIT_PASS, lines: [`${LINE_PREFIX} no changed file.`] };
  }
  const missing = missingReaders(changed, plan, index);
  if (missing.length > 0) {
    return {
      code: EXIT_MISSING,
      lines: [...unparsed, ...renderReport(changed, missing, guide)],
    };
  }
  if (unparsed.length > 0) return { code: EXIT_MISSING, lines: [...unparsed, `Guide: ${guide}`] };
  const line = `${LINE_PREFIX} the plan lists every reader of ${filesText(changed.length)}.`;
  return { code: EXIT_PASS, lines: [line] };
}

function planText(
  input: Exclude<PlanInput, { readonly kind: 'paths' }>,
  sources: Sources,
): Op<string, PlanReadersError> {
  return input.kind === 'plan' ? sources.readText(input.file) : sources.issueBody(input.number);
}

function execute(options: Options, sources: Sources): Op<Outcome, PlanReadersError> {
  return op<{ errors: PlanReadersError }>('execute')(async (ctx) => {
    const { input, guide, root } = options;
    if (input.kind === 'paths') {
      const index = await ctx.use(readRepository(root, sources));
      if (!input.paths.every((entry) => index.tracked.has(entry))) {
        return { code: EXIT_USAGE, lines: [USAGE] };
      }
      const listed = [...new Set(input.paths)];
      return reportOf({ listed, staysGreen: [], unparsed: [] }, index, guide);
    }
    const text = await ctx.use(planText(input, sources));
    const index = await ctx.use(readRepository(root, sources));
    return reportOf(parsePlan(text, index.tracked), index, guide);
  });
}

export function run(args: readonly string[], sources: Sources): Op<Outcome> {
  return op('plan-readers')(async (ctx) => {
    const options = parseOptions(args);
    if (options === undefined) return { code: EXIT_USAGE, lines: [USAGE] };
    const done = await ctx.use(settle(execute(options, sources)));
    if (done.kind === 'ok') return done.value;
    if (done.kind !== 'failure') return panic(causeOf(done));
    return { code: EXIT_USAGE, lines: [`${LINE_PREFIX} ${done.error.message}.`, USAGE] };
  });
}
