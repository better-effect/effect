import path from 'node:path';
import { causeOf, ok, op, panic, settle } from '@better-effect/kernel';
import type { Op, SyncResult } from '@better-effect/kernel';
import { git, mapIoError, readText } from '@better-effect/tools-io';
import { DEFAULT_REPOSITORY, ghCallWithRetry } from '@better-effect/tools-pick';
import { PlanReadersError } from './errors.ts';
import { findImporters, IMPORTERS_FIX } from './importers.ts';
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
  'usage: plan-readers --guide <path> (--plan <file> | --issue <n> | --paths <a,b,...>) [--root <dir>] [--report readers|importers]';
export const UNPARSED_FIX = 'Fix: write each path of the heading in full, and close each "{".';
const INPUT_NAMES: readonly string[] = Object.freeze(['--plan', '--issue', '--paths']);
const OPTION_NAMES: readonly string[] = Object.freeze([
  ...INPUT_NAMES,
  '--guide',
  '--root',
  '--report',
]);
const REPORTS: readonly Report[] = Object.freeze(['readers', 'importers'] as const);
const ISSUE_NUMBER: Readonly<RegExp> = Object.freeze(/^[1-9]\d*$/);

type Report = 'readers' | 'importers';

type PlanInput =
  | { readonly kind: 'plan'; readonly file: string }
  | { readonly kind: 'issue'; readonly number: number }
  | { readonly kind: 'paths'; readonly paths: readonly string[] };

interface Options {
  readonly input: PlanInput;
  readonly guide: string;
  readonly root: string;
  readonly report: Report;
}

function readOnce<A>(
  name: string,
  read: () => SyncResult<A, PlanReadersError>,
): Op<A, PlanReadersError> {
  return op<{ errors: PlanReadersError }>(name)(async (ctx) => {
    const answer = read();
    if (answer.kind === 'failure') return ctx.fail(answer.error);
    if (answer.kind === 'defect') return panic(answer.defect);
    return Promise.resolve(answer.value);
  });
}

function fileText(file: string): Op<string, PlanReadersError> {
  return readOnce('file-text', () =>
    mapIoError(
      readText(file),
      (error) =>
        new PlanReadersError({ message: `cannot read ${file}: ${error.message}`, cause: error }),
    ),
  );
}

function trackedPaths(root: string): Op<readonly string[], PlanReadersError> {
  return readOnce('tracked-paths', () => {
    const listed = mapIoError(
      git(root, ['ls-files', '-z']),
      (error) => new PlanReadersError({ message: error.message, cause: error }),
    );
    if (listed.kind !== 'ok') return listed;
    const names = listed.value.toString('utf8').split('\0');
    return ok(names.filter((name) => name !== ''));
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

function optionValues(args: readonly string[]): ReadonlyMap<string, string> | undefined {
  const names = args.filter((_entry, at) => at % 2 === 0);
  if (args.length % 2 !== 0 || new Set(names).size !== names.length) return undefined;
  if (!names.every((name) => OPTION_NAMES.includes(name))) return undefined;
  return new Map(names.map((name, at) => [name, args[at * 2 + 1] ?? ''] as const));
}

function parseOptions(args: readonly string[]): Options | undefined {
  const values = optionValues(args);
  if (values === undefined) return undefined;
  const input = inputOf(values);
  const guide = values.get('--guide');
  if (input === undefined || guide === undefined || guide === '') return undefined;
  const wanted = values.get('--report') ?? 'readers';
  const report = REPORTS.find((name) => name === wanted);
  if (report === undefined || (report === 'importers' && input.kind === 'paths')) return undefined;
  return { input, guide, root: values.get('--root') ?? process.cwd(), report };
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

function importersReport(text: string, index: RepositoryIndex, guide: string): Outcome {
  const { listed, staysGreen } = parsePlan(text, index.tracked);
  const known = [...listed, ...staysGreen];
  const missing = findImporters(text, index).filter(
    (importer) => !known.some((entry) => covers(entry, importer.path)),
  );
  if (missing.length === 0) {
    return {
      code: EXIT_PASS,
      lines: [`${LINE_PREFIX} the plan lists every importer of a changed name.`],
    };
  }
  const names = [...new Set(missing.map(({ name }) => name))].toSorted();
  const files = new Set(missing.map((importer) => importer.path)).size;
  const importers = files === 1 ? 'file that imports' : 'files that import';
  return {
    code: EXIT_MISSING,
    lines: [
      `${LINE_PREFIX} the plan does not list ${String(files)} ${importers} a changed name (${names.join(', ')}).`,
      IMPORTERS_FIX,
      ...missing.map((importer) => `  ${importer.path} (${importer.reason})`),
      `Guide: ${guide}`,
    ],
  };
}

function planText(
  input: Exclude<PlanInput, { readonly kind: 'paths' }>,
  sources: Sources,
): Op<string, PlanReadersError> {
  return input.kind === 'plan' ? sources.readText(input.file) : sources.issueBody(input.number);
}

function execute(options: Options, sources: Sources): Op<Outcome, PlanReadersError> {
  return op<{ errors: PlanReadersError }>('execute')(async (ctx) => {
    const { input, guide, root, report } = options;
    if (input.kind === 'paths') {
      const index = await ctx.use(readRepository(root, sources));
      if (!input.paths.every((entry) => index.tracked.has(entry))) {
        return { code: EXIT_USAGE, lines: [USAGE] };
      }
      const listed = [...new Set(input.paths)];
      return reportOf({ listed, staysGreen: [], unparsed: [] }, index, guide);
    }
    const text = await ctx.use(planText(input, sources));
    if (report === 'importers') {
      return importersReport(text, await ctx.use(readRepository(root, sources)), guide);
    }
    return ctx.use(readersOfText(text, { root, guide }, sources));
  });
}

export function readersOfText(
  text: string,
  place: { readonly root: string; readonly guide: string },
  sources: Sources = SOURCES,
): Op<Outcome, PlanReadersError> {
  return op<{ errors: PlanReadersError }>('readers-of-text')(async (ctx) => {
    const index = await ctx.use(readRepository(place.root, sources));
    return reportOf(parsePlan(text, index.tracked), index, place.guide);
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
