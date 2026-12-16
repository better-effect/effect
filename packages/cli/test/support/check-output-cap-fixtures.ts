import { expect } from '@rstest/core';
import { check, formatFinding, sortFindings } from '../../src/check.ts';
import type { Exec, ExecResult, Ports } from '../../src/ports.ts';
import type { CheckFinding, CheckResult, ProjectInfo } from '../../src/types.ts';
import { failingWritePorts, makeProject, projectInfo, readFileText, realPorts } from './project.ts';
import { promiseOfOp } from '../../src/airlocks/op-promise.ts';

export const OUTPUT_LIMIT = 200;
export const REPORT_FILE = 'be-check.jsonl';
export const SOURCE_RULE = '@better-effect/no-effect-import';
export const LOCKFILE_RULE = 'CK-03';
export const MANIFEST_RULE = 'CK-02';
export const UNAVAILABLE_RULE = 'jscpd/unavailable';

const CLEAN_PACKAGE = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0' },
});
export const LATE_SOURCE =
  "import { Schedule } from 'effect/Schedule';\nexport const later = Schedule;\n";
export const CLEAN_SOURCE = 'export const clean = 1;\n';
export const STALE_REPORT =
  '{"severity":"error","rule":"stale","file":"gone.ts","message":"old"}\n';

const idleExec: Exec = {
  run: async (): Promise<ExecResult> => Promise.resolve({ code: 0, stdout: '', stderr: '' }),
};
export const ports: Ports = { ...realPorts, exec: idleExec };

function lockfileOf(libs: number): string {
  const lines = ["lockfileVersion: '9.0'", 'importers:', '  .:', '    dependencies:'];
  for (let n = 1; n <= libs; n += 1) {
    lines.push(`      lib-${String(n)}:`, '        specifier: 1.0.0', '        version: 1.0.0');
  }
  lines.push('packages:');
  for (let n = 1; n <= libs; n += 1) {
    lines.push(`  lib-${String(n)}@1.0.0:`, '    resolution: {integrity: sha512-aaa}');
    lines.push(`  '@effect/pkg-${String(n)}@0.1.0':`, '    resolution: {integrity: sha512-bbb}');
  }
  lines.push('snapshots:');
  for (let n = 1; n <= libs; n += 1) {
    lines.push(
      `  lib-${String(n)}@1.0.0:`,
      '    dependencies:',
      `      '@effect/pkg-${String(n)}': 0.1.0`,
    );
    lines.push(`  '@effect/pkg-${String(n)}@0.1.0': {}`);
  }
  lines.push('');
  return lines.join('\n');
}

export function rootSources(count: number, from = 1): Record<string, string> {
  const files: Record<string, string> = {};
  for (let n = from; n < from + count; n += 1) {
    files[`f${String(n).padStart(3, '0')}.ts`] = LATE_SOURCE;
  }
  return files;
}

interface Fixture {
  readonly dir: string;
  readonly project: ProjectInfo;
  readonly result: CheckResult;
}

export async function fixtureOf(files: Readonly<Record<string, string>>): Promise<Fixture> {
  const dir = await makeProject(files);
  const project = await projectInfo(dir);
  const result = await promiseOfOp(check(project, { strict: false, json: false }, ports));
  return { dir, project, result };
}

export async function projectWith(findings: number, warnings: number): Promise<Fixture> {
  const files: Record<string, string> = {
    'package.json': CLEAN_PACKAGE,
    'clean.ts': CLEAN_SOURCE,
    ...rootSources(findings),
  };
  if (warnings > 0) files['pnpm-lock.yaml'] = lockfileOf(warnings);
  const fixture = await fixtureOf(files);
  expect(fixture.result.findings).toHaveLength(findings);
  expect(fixture.result.warnings).toHaveLength(warnings);
  return fixture;
}

function textLine(finding: CheckFinding, severity: 'error' | 'warn'): string {
  return severity === 'warn' ? `warning: ${formatFinding(finding)}` : formatFinding(finding);
}

export function jsonLine(result: CheckResult): string {
  return JSON.stringify({ presets: result.presets, findings: result.findings });
}

export function printedOf(result: CheckResult): string[] {
  return [
    ...sortFindings(result.findings).map((finding) => textLine(finding, 'error')),
    ...sortFindings(result.warnings).map((finding) => textLine(finding, 'warn')),
  ];
}

export function footerOf(lines: readonly string[]): readonly string[] {
  return lines.slice(-2);
}

function reportLines(text: string): string[] {
  expect(text.endsWith('\n')).toBe(true);
  return text.slice(0, -1).split('\n');
}

export async function reportOf(dir: string): Promise<string[]> {
  return reportLines(await readFileText(dir, REPORT_FILE));
}

export function noteOf(hidden: number, where: string, counts: string): string {
  return `${String(hidden)} more not shown; ${where} (${counts})`;
}

export const WRITTEN = 'the full list is in be-check.jsonl';
export const NOT_WRITTEN = 'the full list could not be written, see the warning below';

export const WRITE_WARNING =
  /^warning: be-check\.jsonl was not written: .+; an existing be-check\.jsonl is from an earlier run$/;

export function failingReport(asked: string[]): Ports {
  const failing = failingWritePorts((path) => {
    asked.push(path);
    return path.includes('be-check.jsonl');
  });
  return { ...failing, exec: idleExec };
}
