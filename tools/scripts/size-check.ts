import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { argv } from 'node:process';
import { err, ok, op, run, unreachable } from '@better-effect/core';
import type { Err, Op, Result } from '@better-effect/core';
import { build } from 'esbuild';
import { gzip } from 'pako';
import { parseJson } from './airlocks/script-io.ts';
import { attemptMeasure, readBudgetsFile } from './airlocks/size-check-io.ts';
import { MeasureError, SizeCheckError } from './size-check-error.ts';

export interface SizeBudget {
  readonly entry: string;
  readonly standalone?: boolean;
}

export interface SizeMeasure {
  readonly raw: number;
  readonly minified: number;
  readonly gzip: number;
  readonly code: string;
}

export const DEFAULT_BUDGETS_FILE = 'tools/scripts/size-budgets.json';

export const SIZE_BUILD_TARGET = 'es2022';

export const GZIP_LEVEL = 9;

export const EXIT_OK = 0;

export const EXIT_FAILED = 1;

export const EXIT_USAGE = 2;

export function gzipSize(code: string): number {
  return gzip(code, { level: GZIP_LEVEL }).byteLength;
}

export const EXTERNAL_IMPORTS: readonly string[] = ['@better-effect/*', 'node:*', 'zod', 'zod/*'];

export const STANDALONE_EXTERNAL_IMPORTS: readonly string[] = ['node:*', 'zod', 'zod/*'];

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const usageError = (message: string): Err<SizeCheckError> => err(new SizeCheckError({ message }));

function parseBudget(project: string, value: unknown): Result<SizeBudget, SizeCheckError> {
  const entry = isRecord(value) ? value['entry'] : undefined;
  const standalone = isRecord(value) ? value['standalone'] : undefined;
  if (typeof entry !== 'string') {
    return usageError(`invalid size budgets: ${project} needs a string "entry"`);
  }
  if (standalone !== undefined && typeof standalone !== 'boolean') {
    return usageError(`invalid size budgets: ${project} has a non-boolean "standalone"`);
  }
  return ok(standalone === true ? { entry, standalone: true } : { entry });
}

export async function parseBudgets(
  text: string,
): Promise<Result<ReadonlyMap<string, SizeBudget>, SizeCheckError>> {
  const parsed = await parseJson(text, 'size budgets');
  if (parsed.kind === 'failure') return usageError('invalid size budgets: not valid JSON');
  if (parsed.kind !== 'ok') return unreachable(parsed.kind);
  if (!isRecord(parsed.value)) return usageError('invalid size budgets: expected an object');
  const budgets = new Map<string, SizeBudget>();
  for (const [project, value] of Object.entries(parsed.value)) {
    const budget = parseBudget(project, value);
    if (budget.kind !== 'ok') return budget;
    budgets.set(project, budget.value);
  }
  return ok(budgets);
}

export async function measure(
  entryPath: string,
  standalone = false,
): Promise<Result<SizeMeasure, MeasureError>> {
  const built = await attemptMeasure(async () => ({
    result: await build({
      entryPoints: [entryPath],
      bundle: true,
      minify: true,
      format: 'esm',
      platform: 'neutral',
      target: SIZE_BUILD_TARGET,
      write: false,
      legalComments: 'none',
      external: standalone ? [...STANDALONE_EXTERNAL_IMPORTS] : [...EXTERNAL_IMPORTS],
      logLevel: 'silent',
    }),
    raw: statSync(entryPath).size,
  }));
  if (built.kind !== 'ok') return built;
  const code = built.value.result.outputFiles[0]?.text;
  if (code === undefined) {
    return err(new MeasureError({ message: `esbuild produced no output for ${entryPath}` }));
  }
  return ok({
    raw: built.value.raw,
    minified: Buffer.byteLength(code),
    gzip: gzipSize(code),
    code,
  });
}

interface Options {
  readonly project: string | undefined;
  readonly budgets: string;
  readonly json: boolean;
}

function parseArgs(args: readonly string[]): Options | string {
  let project: string | undefined;
  let budgets = DEFAULT_BUDGETS_FILE;
  let json = false;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? '';
    if (arg === '--json') {
      json = true;
    } else if (arg === '--budgets') {
      const value = args[index + 1];
      if (value === undefined) {
        return 'missing value for --budgets';
      }
      budgets = value;
      index++;
    } else if (arg.startsWith('--')) {
      return `unknown option: ${arg}`;
    } else {
      project ??= arg;
    }
  }
  return { project, budgets, json };
}

interface SizeRow {
  readonly project: string;
  readonly entry: string;
  readonly entryPath: string;
  readonly standalone: boolean;
}

async function resolveRows(
  options: Options,
  project: string,
  cwd: string,
): Promise<Result<readonly SizeRow[], SizeCheckError>> {
  const text = await readBudgetsFile(path.resolve(cwd, options.budgets));
  if (text.kind !== 'ok') return text;
  const budgets = await parseBudgets(text.value);
  if (budgets.kind !== 'ok') return budgets;
  const exact = budgets.value.get(project);
  const selected: readonly (readonly [string, SizeBudget])[] =
    exact === undefined
      ? [...budgets.value].filter(([key]) => key.startsWith(`${project}/`))
      : [[project, exact]];
  if (selected.length === 0) {
    return usageError(`${project}: no size budget in ${options.budgets}`);
  }
  const rows: SizeRow[] = [];
  for (const [name, budget] of selected) {
    const entryPath = path.resolve(cwd, budget.entry);
    if (!existsSync(entryPath)) {
      return usageError(`${name}: ${budget.entry} not found; run the build first`);
    }
    rows.push({
      project: name,
      entry: budget.entry,
      entryPath,
      standalone: budget.standalone === true,
    });
  }
  return ok(rows);
}

type SizeFailure = SizeCheckError | MeasureError;

async function execute(args: readonly string[], cwd: string): Promise<Result<number, SizeFailure>> {
  const options = parseArgs(args);
  if (typeof options === 'string') return usageError(options);
  const { project } = options;
  if (project === undefined) {
    return usageError('usage: size-check.ts <project> [--budgets <file>] [--json]');
  }
  const resolved = await resolveRows(options, project, cwd);
  if (resolved.kind !== 'ok') return resolved;
  for (const row of resolved.value) {
    const measured = await measure(row.entryPath, row.standalone);
    if (measured.kind !== 'ok') return measured;
    if (options.json) {
      console.log(
        JSON.stringify({
          project: row.project,
          entry: row.entry,
          raw: measured.value.raw,
          minified: measured.value.minified,
          gzip: measured.value.gzip,
        }),
      );
    } else {
      console.log(`${row.project}: ${String(measured.value.gzip)} B min+gz`);
    }
  }
  return ok(EXIT_OK);
}

const program = (args: readonly string[], cwd: string): Op<number, SizeFailure> =>
  op<{ errors: SizeFailure }>('size-check')(async (ctx) => {
    const result = await execute(args, cwd);
    if (result.kind === 'ok') return result.value;
    return result.kind === 'failure' ? ctx.fail(result.error) : unreachable(result.kind);
  });

function describe(outcome: Result<number, SizeFailure>): string {
  switch (outcome.kind) {
    case 'ok':
      return '';
    case 'failure':
      return outcome.error.message;
    case 'defect':
      return outcome.defect instanceof Error ? outcome.defect.message : String(outcome.defect);
    case 'aborted':
      return outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason);
    default:
      return outcome satisfies never;
  }
}

export async function main(args: readonly string[], cwd: string): Promise<number> {
  const outcome = await run(program(args, cwd));
  if (outcome.kind === 'ok') return outcome.value;
  console.error(describe(outcome));
  return outcome.kind === 'failure' && outcome.error instanceof SizeCheckError
    ? EXIT_USAGE
    : EXIT_FAILED;
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
