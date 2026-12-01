import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { argv } from 'node:process';
import { build } from 'esbuild';
import { gzip } from 'pako';

export interface SizeBudget {
  readonly entry: string;
  readonly limitBytes: number;
}

export interface SizeMeasure {
  readonly raw: number;
  readonly minified: number;
  readonly gzip: number;
  readonly code: string;
}

/** Budgets file, relative to the working directory. */
export const DEFAULT_BUDGETS_FILE = 'tools/scripts/size-budgets.json';

/** gzip level used for the budget (smallest output). */
export const GZIP_LEVEL = 9;

/**
 * gzip byte count of `code` at {@link GZIP_LEVEL}, computed with pako (pure-JS port of classic zlib 1.2.x),
 * so the number is the same on every Node build. `node:zlib` is not used: official Node builds bundle
 * Chromium's zlib, Homebrew's links the system zlib, and their level-9 outputs differ by a few bytes (T-1262).
 */
export function gzipSize(code: string): number {
  return gzip(code, { level: GZIP_LEVEL }).byteLength;
}

/** Imports that stay external so each package is measured alone (zod: an optional peer, loaded only when present). */
export const EXTERNAL_IMPORTS: readonly string[] = ['@better-effect/*', 'node:*', 'zod', 'zod/*'];

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseBudgets(text: string): ReadonlyMap<string, SizeBudget> {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('invalid size budgets: not valid JSON');
  }
  if (!isRecord(data)) {
    throw new Error('invalid size budgets: expected an object');
  }
  const budgets = new Map<string, SizeBudget>();
  for (const [project, value] of Object.entries(data)) {
    const entry = isRecord(value) ? value['entry'] : undefined;
    const limit = isRecord(value) ? value['limitBytes'] : undefined;
    if (
      typeof entry !== 'string' ||
      typeof limit !== 'number' ||
      !Number.isInteger(limit) ||
      limit <= 0
    ) {
      throw new Error(
        `invalid size budgets: ${project} needs a string "entry" and a positive integer "limitBytes"`,
      );
    }
    budgets.set(project, { entry, limitBytes: limit });
  }
  return budgets;
}

export async function measure(entryPath: string): Promise<SizeMeasure> {
  const result = await build({
    entryPoints: [entryPath],
    bundle: true,
    minify: true,
    format: 'esm',
    platform: 'neutral',
    target: 'es2023',
    write: false,
    legalComments: 'none',
    external: [...EXTERNAL_IMPORTS],
    logLevel: 'silent',
  });
  const code = result.outputFiles[0]?.text;
  if (code === undefined) {
    throw new Error(`esbuild produced no output for ${entryPath}`);
  }
  return {
    raw: statSync(entryPath).size,
    minified: Buffer.byteLength(code),
    gzip: gzipSize(code),
    code,
  };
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

export async function main(args: readonly string[], cwd: string): Promise<number> {
  const options = parseArgs(args);
  if (typeof options === 'string') {
    console.error(options);
    return 2;
  }
  const { project } = options;
  if (project === undefined) {
    console.error('usage: size-check.ts <project> [--budgets <file>] [--json]');
    return 2;
  }
  let budget: SizeBudget | undefined;
  try {
    budget = parseBudgets(readFileSync(path.resolve(cwd, options.budgets), 'utf8')).get(project);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 2;
  }
  if (budget === undefined) {
    console.error(`${project}: no size budget in ${options.budgets}`);
    return 2;
  }
  const entryPath = path.resolve(cwd, budget.entry);
  if (!existsSync(entryPath)) {
    console.error(`${project}: ${budget.entry} not found; run the build first`);
    return 2;
  }
  const measured = await measure(entryPath);
  const ok = measured.gzip <= budget.limitBytes;
  if (options.json) {
    console.log(
      JSON.stringify({
        project,
        entry: budget.entry,
        raw: measured.raw,
        minified: measured.minified,
        gzip: measured.gzip,
        limitBytes: budget.limitBytes,
        ok,
      }),
    );
  } else if (ok) {
    console.log(
      `${project}: ${String(measured.gzip)} B min+gz (budget ${String(budget.limitBytes)} B) ok`,
    );
  } else {
    console.error(
      `${project}: ${String(measured.gzip)} B min+gz over budget ${String(budget.limitBytes)} B`,
    );
  }
  return ok ? 0 : 1;
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
