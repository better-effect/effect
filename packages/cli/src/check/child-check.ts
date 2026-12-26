import { NamedError, op, panic, settleSync } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { entryPath, executablePath } from '../process-info.ts';
import type { check } from '../check.ts';
import type { Ports } from '../ports.ts';
import type { CheckFinding, CheckPreset, CheckResult } from '../types.ts';
import { FINDING_PREFIX, lintedRules } from './lint.ts';
import { EFFECT_PRESETS, detectPresets, scopeOf } from './presets.ts';

export const CHILD_CHECK_OUTPUT_LIMIT: number = 64 * 1024 * 1024;

const NOT_FINDINGS_DETAIL = 'the output is not a JSON object with presets and findings';

const UNKNOWN_ENTRY_DETAIL = 'the CLI entry of this process is unknown';

export class ChildCheckError extends NamedError('ChildCheckError')<{
  readonly message: string;
  readonly code: number;
  readonly detail: string;
}> {}

function failed(code: number, detail: string): never {
  return panic(
    new ChildCheckError({
      message: `the child check exited ${String(code)}: ${detail}`,
      code,
      detail,
    }),
  );
}

function isFinding(value: unknown): value is CheckFinding {
  if (typeof value !== 'object' || value === null) return false;
  const line: unknown = Reflect.get(value, 'line');
  return (
    typeof Reflect.get(value, 'rule') === 'string' &&
    typeof Reflect.get(value, 'file') === 'string' &&
    typeof Reflect.get(value, 'message') === 'string' &&
    (line === undefined || typeof line === 'number')
  );
}

function isFindings(value: unknown): value is readonly CheckFinding[] {
  return Array.isArray(value) && value.every(isFinding);
}

function isPresets(value: unknown): value is readonly CheckPreset[] {
  return (
    Array.isArray(value) &&
    value.every((entry: unknown) => EFFECT_PRESETS.some((preset) => preset === entry))
  );
}

interface ChildReport {
  readonly findings: readonly CheckFinding[];
  readonly presets: readonly CheckPreset[];
}

function reportOf(value: unknown): ChildReport | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const findings: unknown = Reflect.get(value, 'findings');
  const presets: unknown = Reflect.get(value, 'presets');
  return isFindings(findings) && isPresets(presets) ? { findings, presets } : undefined;
}

function resultOf({ findings, presets }: ChildReport): CheckResult {
  return {
    findings,
    warnings: [],
    clean: findings.length === 0,
    presets,
    progress: { files: 0, filesWithEffect: 0 },
    exitCode: findings.length === 0 ? 0 : 1,
  };
}

function samePresets(left: readonly CheckPreset[], right: readonly CheckPreset[]): boolean {
  return left.length === right.length && left.every((preset, index) => preset === right[index]);
}

const scopedReport = (
  report: ChildReport,
  cwd: string,
  files: readonly string[] | undefined,
  ports: Ports,
): Op<ChildReport> =>
  op('scopedReport')(async (ctx): Promise<ChildReport> => {
    if (files === undefined || files.length === 0) return report;
    const { presets } = await ctx.use(detectPresets(cwd, ports, scopeOf(cwd, files)));
    if (samePresets(presets, report.presets)) return report;
    const linted = await lintedRules(presets);
    const findings = report.findings.filter(
      (finding) => !finding.rule.startsWith(FINDING_PREFIX) || linted.has(finding.rule),
    );
    return { presets, findings };
  });

export const childCheck: typeof check = (project, options, ports) =>
  op('childCheck')(async (ctx): Promise<CheckResult> => {
    const { files } = options;
    const entry = entryPath();
    if (entry === undefined) return failed(0, UNKNOWN_ENTRY_DETAIL);
    const args = [entry, 'check', '--format=json'];
    const output = await ports.exec.run(executablePath(), args, project.cwd, {
      maxBuffer: CHILD_CHECK_OUTPUT_LIMIT,
      signal: ctx.signal,
    });
    const detail = output.stderr.trim();
    if (output.code !== 0 && output.code !== 1) return failed(output.code, detail);
    const parsed = settleSync(() => {
      const value: unknown = JSON.parse(output.stdout);
      return value;
    });
    const report = parsed.kind === 'ok' ? reportOf(parsed.value) : undefined;
    if (report === undefined) {
      return failed(output.code, detail === '' ? NOT_FINDINGS_DETAIL : detail);
    }
    return resultOf(await ctx.use(scopedReport(report, project.cwd, files, ports)));
  });
