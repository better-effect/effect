import { CHECK_DEFAULTS } from '@better-effect/lint';
import type { CheckOptions } from '../check.ts';
import type { CheckResult } from '../types.ts';
import { autofixableCount } from './catalogue.ts';
import type { CatalogueLookup } from './catalogue.ts';
import { agentBatch, sortFindings } from './finding-order.ts';
import type { AgentBatch } from './finding-order.ts';
import {
  CHECK_OUTPUT_LIMIT,
  capOutput,
  formatFinding,
  outputEntries,
  presetsLine,
  writeWarningLines,
} from './output.ts';

export const SUMMARY_NEXT_STEP = ' Next: better-effect check --fix';

function summaryLine(errors: number, warnings: number, autofixable: number): string {
  const next = autofixable > 0 ? SUMMARY_NEXT_STEP : '';
  return `${String(errors)} errors, ${String(warnings)} warnings, ${String(autofixable)} autofixable.${next}`;
}

export function sortedResult(result: CheckResult): CheckResult {
  return {
    ...result,
    findings: sortFindings(result.findings),
    warnings: sortFindings(result.warnings),
  };
}

export function textReport(
  result: CheckResult,
  lookup: CatalogueLookup,
  failure?: string,
): readonly string[] {
  const { files, filesWithEffect } = result.progress;
  const autofixable = autofixableCount([...result.findings, ...result.warnings], lookup);
  const { lines, note } = capOutput(
    outputEntries(sortedResult(result)),
    CHECK_OUTPUT_LIMIT,
    failure === undefined,
  );
  return [
    ...lines,
    ...(note === undefined ? [] : [note]),
    ...(result.notes ?? []).map((info) => `info: ${formatFinding(info)}`),
    ...presetsLine(result.presets),
    ...writeWarningLines(failure),
    `${String(filesWithEffect)} of ${String(files)} files still use Effect`,
    summaryLine(result.findings.length, result.warnings.length, autofixable),
  ];
}

function rerunCommand(options: CheckOptions): string {
  const size = options.batchSize === undefined ? '' : ` --batch-size ${String(options.batchSize)}`;
  return `better-effect check --format=agent${size}`;
}

function agentLastLine(batch: AgentBatch, options: CheckOptions): string {
  if (batch.total === 0) return 'No findings remain.';
  const command = rerunCommand(options);
  if (batch.left > 0) {
    const remain = batch.left === 1 ? 'more finding remains' : 'more findings remain';
    return `${String(batch.left)} ${remain}; fix this batch, commit, then run \`${command}\` again.`;
  }
  const last = batch.total === 1 ? 'finding; fix it' : `${String(batch.total)} findings; fix them`;
  return `This batch holds the last ${last}, commit, then run \`${command}\` again to confirm that none remain.`;
}

export function agentLines(result: CheckResult, options: CheckOptions): readonly string[] {
  const batch = agentBatch(result.findings, options.batchSize ?? CHECK_DEFAULTS.agentBatchSize);
  return [...batch.shown.map(formatFinding), agentLastLine(batch, options)];
}
