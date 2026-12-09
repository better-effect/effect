import path from 'node:path';
import { ok, op, run, unreachable } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { readTextFile } from './airlocks/behaviour-coverage-io.ts';
import { allowedId, collectSpecIds, loadRowsByPackage, readList } from './files.ts';
import type { Failure, Options, Paths, Step } from './files.ts';
import { computeCoverage, parseRows } from './ledger.ts';
import type { LedgerRow, PackageCoverage } from './ledger.ts';
import { openRatchet } from './ratchet.ts';
import type { Comparison } from './ratchet.ts';

export const DEFAULT_ROWS_DIR = 'ai-plans/rows';
export const DEFAULT_LEDGER = 'docs/specs/behaviour-ledger-all.jsonl';
export const DEFAULT_ALLOW_FILE = 'docs/specs/out-of-scope.json';
export const DEFAULT_ENFORCED_FILE = 'tools/scripts/coverage-enforced.json';
export const DEFAULT_PACKAGES_ROOT = 'packages';

const EXIT_PASSED = 0;
const EXIT_FAILED = 1;
const EXIT_USAGE = 2;

const VALUE_FLAGS: readonly string[] = Object.freeze([
  '--rows',
  '--ledger',
  '--allow',
  '--enforced',
  '--packages-root',
  '--base',
]);

function optionsFrom(values: ReadonlyMap<string, string>, json: boolean): Options {
  return {
    rows: values.get('--rows') ?? DEFAULT_ROWS_DIR,
    ledger: values.get('--ledger') ?? DEFAULT_LEDGER,
    allow: values.get('--allow') ?? DEFAULT_ALLOW_FILE,
    enforced: values.get('--enforced') ?? DEFAULT_ENFORCED_FILE,
    packagesRoot: values.get('--packages-root') ?? DEFAULT_PACKAGES_ROOT,
    base: values.get('--base'),
    json,
  };
}

function storeValueFlag(
  values: Map<string, string>,
  arg: string,
  value: string | undefined,
): string | undefined {
  if (!VALUE_FLAGS.includes(arg)) {
    return `unknown argument: ${arg}`;
  }
  if (value === undefined) {
    return `missing value for ${arg}`;
  }
  values.set(arg, value);
  return undefined;
}

function parseArgs(args: readonly string[]): Options | string {
  const values = new Map<string, string>();
  let json = false;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? '';
    if (arg === '--json') {
      json = true;
      continue;
    }
    const problem = storeValueFlag(values, arg, args[index + 1]);
    if (problem !== undefined) {
      return problem;
    }
    index++;
  }
  return optionsFrom(values, json);
}

function formatPackage(item: PackageCoverage): string[] {
  const pending = !item.enforced && item.uncovered.length > 0 ? ' (pending)' : '';
  const lines = [
    `${item.name}: ${String(item.covered)}/${String(item.spec)} spec rows covered${pending}, ${String(item.allowed)} allowed, ${String(item.open)} open, ${String(item.na)} na`,
  ];
  for (const id of item.enforced ? item.uncovered : []) {
    lines.push(`  ${id}`);
  }
  return lines;
}

function report(
  coverage: readonly PackageCoverage[],
  errors: readonly string[],
  json: boolean,
): void {
  if (json) {
    console.log(
      JSON.stringify(errors.length > 0 ? { packages: coverage, errors } : { packages: coverage }),
    );
    return;
  }
  for (const item of coverage) {
    for (const line of formatPackage(item)) {
      console.log(line);
    }
  }
  for (const message of errors) {
    console.error(message);
  }
}

function finish(
  json: boolean,
  coverage: readonly PackageCoverage[],
  found: readonly string[],
  comparison: Comparison | undefined,
): number {
  const errors = [...found, ...(comparison?.errors ?? [])];
  report(coverage, errors, json);
  if (comparison !== undefined && errors.length === 0 && !json) {
    console.log(comparison.closing);
  }
  return errors.length > 0 ? EXIT_FAILED : EXIT_PASSED;
}

interface Lists {
  readonly ledgerIds: ReadonlySet<string>;
  readonly allowed: ReadonlySet<string>;
  readonly enforced: ReadonlySet<string>;
}

async function readLists(options: Options, paths: Paths): Promise<Step<Lists>> {
  const ledger = await readTextFile(paths.resolve(options.ledger));
  if (ledger.kind !== 'ok') return ledger;
  const rows = await parseRows(ledger.value, paths.display(options.ledger));
  if (rows.kind !== 'ok') return rows;
  const allowed = await readList(paths.resolve(options.allow), 'rows', allowedId);
  if (allowed.kind !== 'ok') return allowed;
  const enforced = await readList(paths.resolve(options.enforced), 'packages', (entry) =>
    typeof entry === 'string' ? entry : undefined,
  );
  if (enforced.kind !== 'ok') return enforced;
  return ok({
    ledgerIds: new Set(rows.value.map((row) => row.id)),
    allowed: new Set(allowed.value),
    enforced: new Set(enforced.value),
  });
}

interface Head {
  readonly coverage: readonly PackageCoverage[];
  readonly errors: readonly string[];
  readonly rowsByPackage: ReadonlyMap<string, readonly LedgerRow[]>;
}

async function headCoverage(options: Options, paths: Paths, lists: Lists): Promise<Step<Head>> {
  const { ledgerIds, allowed, enforced } = lists;
  const errors = [...allowed]
    .filter((id) => !ledgerIds.has(id))
    .map((id) => `unknown ledger id ${id} in allow-list`);
  const specIds = await collectSpecIds(options, paths, ledgerIds, errors);
  if (specIds.kind !== 'ok') return specIds;
  const rows = await loadRowsByPackage(options, paths);
  if (rows.kind !== 'ok') return rows;
  const rowsByPackage = rows.value;
  const coverage = computeCoverage({ rowsByPackage, specIds: specIds.value, allowed, enforced });
  for (const item of coverage) {
    if (item.enforced && item.uncovered.length > 0) {
      errors.push(`${item.name}: ${String(item.uncovered.length)} uncovered spec rows`);
    }
  }
  return ok({ coverage, errors, rowsByPackage });
}

async function execute(options: Options, paths: Paths): Promise<Step<number>> {
  const ratchet =
    options.base === undefined ? ok(undefined) : await openRatchet(options.base, options, paths);
  if (ratchet.kind !== 'ok') return ratchet;
  const lists = await readLists(options, paths);
  if (lists.kind !== 'ok') return lists;
  const head = await headCoverage(options, paths, lists.value);
  if (head.kind !== 'ok') return head;
  const { coverage, errors, rowsByPackage } = head.value;
  const compared = await ratchet.value?.({ rowsByPackage, allowed: lists.value.allowed });
  if (compared !== undefined && compared.kind !== 'ok') return compared;
  return ok(finish(options.json, coverage, errors, compared?.value));
}

const program = (options: Options, paths: Paths): Op<number, Failure> =>
  op<{ errors: Failure }>('behaviour-coverage')(async (ctx) => {
    const result = await execute(options, paths);
    if (result.kind === 'ok') return result.value;
    return result.kind === 'failure' ? ctx.fail(result.error) : unreachable(result.kind);
  });

function describe(outcome: Exclude<Result<number, Failure>, { readonly kind: 'ok' }>): string {
  switch (outcome.kind) {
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
  const options = parseArgs(args);
  if (typeof options === 'string') {
    console.error(options);
    return EXIT_USAGE;
  }
  const resolve = (target: string): string => path.resolve(cwd, target);
  const display = (target: string): string => path.relative(cwd, resolve(target));
  const outcome = await run(program(options, { cwd, resolve, display }));
  if (outcome.kind === 'ok') return outcome.value;
  console.error(describe(outcome));
  return EXIT_USAGE;
}
