import path from 'node:path';
import { parseArgs } from 'node:util';
import { causeOf, err, ok, op, panic, settleSync } from '@better-effect/kernel';
import type { Err, Ok } from '@better-effect/kernel';
import type { ToolMain } from '@better-effect/tools-entry';
import { readText } from '@better-effect/tools-io';
import { BehaviourCoverageFindingsError, BehaviourCoverageUsageError } from './errors.ts';
import type { CoverageFailure } from './errors.ts';
import { collectSpecIDs, fromIo, loadRowsByPackage, ROWS_SUFFIX } from './files.ts';
import type { Options, Paths, RowsByPackage, Step } from './files.ts';
import { computeCoverage, parseRows } from './ledger.ts';
import type { PackageCoverage } from './ledger.ts';
import { loadReports, missingExports } from './targets.ts';
import type { Reports } from './targets.ts';
import { changedPaths, DEFAULT_BASE, isTouched } from './touched.ts';
import { errorMessage } from '@better-effect/kernel/guards';

function refused(message: string): Err<BehaviourCoverageUsageError> {
  return err(new BehaviourCoverageUsageError({ message }));
}

function optionsOf(args: readonly string[]): Ok<Options> | Err<BehaviourCoverageUsageError> {
  const parsed = settleSync(() =>
    parseArgs({
      args,
      options: {
        rows: { type: 'string' },
        ledger: { type: 'string' },
        'packages-root': { type: 'string' },
        base: { type: 'string', default: DEFAULT_BASE },
        json: { type: 'boolean', default: false },
      },
    }),
  );
  if (parsed.kind !== 'ok') return refused(errorMessage(parsed.defect));
  const { rows, ledger, 'packages-root': packagesRoot, base, json } = parsed.value.values;
  if (rows === undefined) return refused('missing argument: --rows');
  if (ledger === undefined) return refused('missing argument: --ledger');
  if (packagesRoot === undefined) return refused('missing argument: --packages-root');
  return ok({ rows, ledger, packagesRoot, base, json });
}

interface Finding {
  readonly name: string;
  readonly id: string;
  readonly touched: boolean;
  readonly missing: readonly string[];
}

interface Head {
  readonly coverage: readonly PackageCoverage[];
  readonly errors: readonly string[];
  readonly rows: RowsByPackage;
  readonly reports: Reports;
}

function findingsOf(
  head: Head,
  changed: ReadonlySet<string>,
  options: Options,
  paths: Paths,
): readonly Finding[] {
  const folder = paths.display(options.packagesRoot);
  const rowsDir = paths.display(options.rows);
  return head.coverage.flatMap((item) => {
    const touched = isTouched(
      changed,
      `${folder}/${item.name}`,
      `${rowsDir}/${item.name}${ROWS_SUFFIX}`,
    );
    const uncovered = new Set(item.uncovered);
    const rows = head.rows.get(item.name) ?? [];
    return rows
      .filter((row) => row.kind === 'spec' && uncovered.has(row.id))
      .map((row) => ({
        name: item.name,
        id: row.id,
        touched,
        missing: missingExports(row, item.name, head.reports),
      }));
  });
}

function formatFinding({ name, id, missing }: Finding): string {
  if (missing.length > 0) {
    return `${name}: spec row ${id} waits for the export ${missing.join(', ')}`;
  }
  return `${name}: spec row ${id} has no test titled [${id}]`;
}

function isWaiting({ missing }: Finding): boolean {
  return missing.length > 0;
}

function isFailure(finding: Finding): boolean {
  return finding.touched && !isWaiting(finding);
}

function report(
  coverage: readonly PackageCoverage[],
  errors: readonly string[],
  findings: readonly Finding[],
  json: boolean,
): void {
  const waiting = findings.filter((finding) => isWaiting(finding));
  const warnings = findings.filter((finding) => !finding.touched && !isWaiting(finding));
  const failures = findings.filter((finding) => isFailure(finding));
  if (json) {
    console.log(
      JSON.stringify({
        packages: coverage,
        warnings: warnings.map(formatFinding),
        waiting: waiting.map(formatFinding),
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
  for (const finding of [...warnings, ...waiting]) {
    console.warn(`warning: ${formatFinding(finding)}`);
  }
  for (const finding of failures) console.error(formatFinding(finding));
  for (const message of errors) console.error(message);
  console.log(
    `behaviour-coverage: ${String(warnings.length)} warnings in untouched packages, ${String(failures.length)} findings in touched packages, ${String(waiting.length)} rows wait for an export`,
  );
}

function finish(
  options: Options,
  coverage: readonly PackageCoverage[],
  found: readonly string[],
  findings: readonly Finding[],
): number {
  report(coverage, found, findings, options.json);
  return found.length + findings.filter((finding) => isFailure(finding)).length;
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
  const reports = loadReports(loaded.value, options, paths);
  if (reports.kind !== 'ok') return reports;
  const coverage = computeCoverage({ rowsByPackage: loaded.value, specIDs: specIDs.value });
  return ok({ coverage, errors, rows: loaded.value, reports: reports.value });
}

function execute(options: Options, paths: Paths): Step<number> {
  const changed = changedPaths(paths.cwd, options.base);
  if (changed.kind !== 'ok') return changed;
  const head = headCoverage(options, paths);
  if (head.kind !== 'ok') return head;
  const { coverage, errors } = head.value;
  const findings = findingsOf(head.value, changed.value, options, paths);
  return ok(finish(options, coverage, errors, findings));
}

export const checkBehaviourCoverage: ToolMain<CoverageFailure> = Object.freeze(
  op<{
    errors: CoverageFailure;
    deps: { readonly args: readonly string[]; readonly cwd: string };
    // eslint-disable-next-line @typescript-eslint/require-await -- an op handler must return a promise, and the checks are synchronous
  }>('behaviour-coverage')(async (ctx) => {
    const { args, cwd } = ctx.deps;
    const options = optionsOf(args);
    if (options.kind !== 'ok') return ctx.fail(options.error);
    const resolve = (target: string): string => path.resolve(cwd, target);
    const display = (target: string): string => path.relative(cwd, resolve(target));
    const result = execute(options.value, { cwd, resolve, display });
    if (result.kind === 'failure') return ctx.fail(result.error);
    if (result.kind !== 'ok') return panic(causeOf(result));
    if (result.value > 0) {
      const message = `${String(result.value)} findings`;
      return ctx.fail(new BehaviourCoverageFindingsError({ message }));
    }
    return undefined;
  }),
);
