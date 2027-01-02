import { causeOf, op, panic, settle } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { join } from 'node:path';
import { writeAtomic } from '../atomic-write.ts';
import type { Ports } from '../ports.ts';
import type { CheckFinding, CheckPreset, CheckResult } from '../types.ts';
import { errorMessage } from '@better-effect/kernel/guards';

export const CHECK_OUTPUT_LIMIT = 200;

export const CHECK_REPORT_FILE = 'be-check.jsonl';

const WRITTEN_PLACE = `the full list is in ${CHECK_REPORT_FILE}`;

const UNWRITTEN_PLACE = 'the full list could not be written, see the warning below';

export interface OutputEntry {
  readonly severity: 'error' | 'warn';
  readonly finding: CheckFinding;
  readonly line: string;
}

export interface CappedOutput {
  readonly lines: readonly string[];
  readonly note: string | undefined;
}

export function formatFinding(finding: CheckFinding): string {
  const place =
    finding.line === undefined ? finding.file : `${finding.file}:${String(finding.line)}`;
  return `${place}: ${finding.rule}: ${finding.message}`;
}

export function outputEntries(result: CheckResult): readonly OutputEntry[] {
  return [
    ...result.findings.map((finding): OutputEntry => {
      return { severity: 'error', finding, line: formatFinding(finding) };
    }),
    ...result.warnings.map((finding): OutputEntry => {
      return { severity: 'warn', finding, line: `warning: ${formatFinding(finding)}` };
    }),
  ];
}

function byCountThenRule(
  [left, many]: readonly [string, number],
  [right, few]: readonly [string, number],
): number {
  if (many !== few) return few - many;
  return left < right ? -1 : 1;
}

function countsPerRule(entries: readonly OutputEntry[]): string {
  const counts = new Map<string, number>();
  for (const { finding } of entries) counts.set(finding.rule, (counts.get(finding.rule) ?? 0) + 1);
  return [...counts]
    .toSorted(byCountThenRule)
    .map(([rule, count]) => `${rule} ×${String(count)}`)
    .join(', ');
}

export function capOutput(
  entries: readonly OutputEntry[],
  limit: number,
  written: boolean,
): CappedOutput {
  const lines = entries.slice(0, limit).map((entry) => entry.line);
  const hidden = entries.slice(limit);
  if (hidden.length === 0) return { lines, note: undefined };
  const place = written ? WRITTEN_PLACE : UNWRITTEN_PLACE;
  return {
    lines,
    note: `${String(hidden.length)} more not shown; ${place} (${countsPerRule(hidden)})`,
  };
}

export function reportText(entries: readonly OutputEntry[]): string {
  return entries
    .map(({ severity, finding: { rule, file, line, message } }) => {
      return `${JSON.stringify({ severity, rule, file, line, message })}\n`;
    })
    .join('');
}

export const writeOutputFile = (ports: Ports, cwd: string, text: string): Op<string | undefined> =>
  op('writeOutputFile')(async (ctx): Promise<string | undefined> => {
    const written = await ctx.use(
      settle(
        op('writeCheckReport')(async (inner) =>
          inner.use(writeAtomic(ports, join(cwd, CHECK_REPORT_FILE), text)),
        ),
      ),
    );
    if (written.kind === 'aborted') return panic(written.reason);
    if (written.kind === 'ok') return undefined;
    return errorMessage(causeOf(written));
  });

export function writeWarningLines(reason: string | undefined): readonly string[] {
  if (reason === undefined) return [];
  return [
    `warning: ${CHECK_REPORT_FILE} was not written: ${reason}; an existing ${CHECK_REPORT_FILE} is from an earlier run`,
  ];
}

export function presetsLine(presets: readonly CheckPreset[] | undefined): readonly string[] {
  return presets === undefined ? [] : [`presets: ${presets.join(', ')}`];
}
