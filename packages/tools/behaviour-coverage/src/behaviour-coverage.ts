import path from 'node:path';
import { causeOf, ok, op, panic, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { readText } from '@better-effect/tools-io';
import { collectSpecIDs, fromIo, loadRowsByPackage, ROWS_SUFFIX } from './files.ts';
import type { Failure, Options, Paths, Step } from './files.ts';
import { computeCoverage, parseRows } from './ledger.ts';
import type { PackageCoverage } from './ledger.ts';
import { changedPaths, DEFAULT_BASE, isTouched } from './touched.ts';
import { outcomeMessage } from '@better-effect/kernel/guards';

const EXIT_PASSED = 0;
const EXIT_FAILED = 1;
const EXIT_USAGE = 2;

const VALUE_FLAGS: readonly string[] = Object.freeze([
  '--rows',
  '--ledger',
  '--packages-root',
  '--base',
]);

const REQUIRED_FLAGS: readonly string[] = Object.freeze(['--rows', '--ledger', '--packages-root']);

function optionsFrom(values: ReadonlyMap<string, string>, json: boolean): Options | string {
  const missing = REQUIRED_FLAGS.find((flag) => !values.has(flag));
  if (missing !== undefined) return `missing argument: ${missing}`;
  return {
    rows: values.get('--rows') ?? '',
    ledger: values.get('--ledger') ?? '',
    packagesRoot: values.get('--packages-root') ?? '',
    base: values.get('--base') ?? DEFAULT_BASE,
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

interface Finding {
  readonly name: string;
  readonly id: string;
  readonly touched: boolean;
}

function findingsOf(
  coverage: readonly PackageCoverage[],
  changed: ReadonlySet<string>,
  options: Options,
  paths: Paths,
): readonly Finding[] {
  const folder = paths.display(options.packagesRoot);
  const rowsDir = paths.display(options.rows);
  return coverage.flatMap((item) => {
    const touched = isTouched(
      changed,
      `${folder}/${item.name}`,
      `${rowsDir}/${item.name}${ROWS_SUFFIX}`,
    );
    return item.uncovered.map((id) => ({ name: item.name, id, touched }));
  });
}

function formatFinding({ name, id }: Finding): string {
  return `${name}: spec row ${id} has no test titled [${id}]`;
}

function report(
  coverage: readonly PackageCoverage[],
  errors: readonly string[],
  findings: readonly Finding[],
  json: boolean,
): void {
  const warnings = findings.filter(({ touched }) => !touched);
  const failures = findings.filter(({ touched }) => touched);
  if (json) {
    console.log(
      JSON.stringify({
        packages: coverage,
        warnings: warnings.map(formatFinding),
        failures: failures.map(formatFinding),
        ...(errors.length > 0 ? { errors } : {}),
      }),
    );
    return;
  }
  for (const item of coverage) {
    console.log(
      `${item.name}: ${String(item.covered)}/${String(item.spec)} spec rows covered, ${String(item.open)} open, ${String(item.na)} na`,
    );
  }
  for (const finding of warnings) console.warn(`warning: ${formatFinding(finding)}`);
  for (const finding of failures) console.error(formatFinding(finding));
  for (const message of errors) console.error(message);
  console.log(
    `behaviour-coverage: ${String(warnings.length)} warnings in untouched packages, ${String(failures.length)} findings in touched packages`,
  );
}

function finish(
  options: Options,
  coverage: readonly PackageCoverage[],
  found: readonly string[],
  findings: readonly Finding[],
): number {
  report(coverage, found, findings, options.json);
  const failed = found.length > 0 || findings.some(({ touched }) => touched);
  return failed ? EXIT_FAILED : EXIT_PASSED;
}

interface Head {
  readonly coverage: readonly PackageCoverage[];
  readonly errors: readonly string[];
}

function headCoverage(options: Options, paths: Paths): Step<Head> {
  const ledger = fromIo(readText(paths.resolve(options.ledger)));
  if (ledger.kind !== 'ok') return ledger;
  const rows = parseRows(ledger.value, paths.display(options.ledger));
  if (rows.kind !== 'ok') return rows;
  const ledgerIDs = new Set(rows.value.map((row) => row.id));
  const errors: string[] = [];
  const specIDs = collectSpecIDs(options, paths, ledgerIDs, errors);
  if (specIDs.kind !== 'ok') return specIDs;
  const loaded = loadRowsByPackage(options, paths);
  if (loaded.kind !== 'ok') return loaded;
  const coverage = computeCoverage({ rowsByPackage: loaded.value, specIDs: specIDs.value });
  return ok({ coverage, errors });
}

function execute(options: Options, paths: Paths): Step<number> {
  const changed = changedPaths(paths.cwd, options.base);
  if (changed.kind !== 'ok') return changed;
  const head = headCoverage(options, paths);
  if (head.kind !== 'ok') return head;
  const { coverage, errors } = head.value;
  const findings = findingsOf(coverage, changed.value, options, paths);
  return ok(finish(options, coverage, errors, findings));
}

const program = (options: Options, paths: Paths): Op<number, Failure> =>
  // eslint-disable-next-line @typescript-eslint/require-await -- an op handler must return a promise, and the checks are synchronous
  op<{ errors: Failure }>('behaviour-coverage')(async (ctx) => {
    const result = execute(options, paths);
    if (result.kind === 'failure') return ctx.fail(result.error);
    if (result.kind !== 'ok') return panic(causeOf(result));
    return result.value;
  });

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
  console.error(outcomeMessage(outcome));
  return EXIT_USAGE;
}
