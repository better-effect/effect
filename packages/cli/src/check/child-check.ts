import { NamedError, panic } from '@better-effect/core';
import { attempt } from '../airlocks/attempt.ts';
import { entryPath } from '../airlocks/process.ts';
import type { check } from '../check.ts';
import type { CheckFinding, CheckResult } from '../types.ts';

export const CHILD_CHECK_OUTPUT_LIMIT: number = 64 * 1024 * 1024;

const NOT_FINDINGS_DETAIL = 'the output is not a JSON array of findings';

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

function resultOf(findings: readonly CheckFinding[]): CheckResult {
  return {
    findings,
    warnings: [],
    clean: findings.length === 0,
    progress: { files: 0, filesWithEffect: 0 },
    exitCode: findings.length === 0 ? 0 : 1,
  };
}

export const childCheck: typeof check = async (project, options, ports) => {
  const entry = entryPath();
  if (entry === undefined) return failed(0, UNKNOWN_ENTRY_DETAIL);
  const args = [entry, 'check', '--format=json', ...(options.strict ? ['--strict'] : [])];
  const output = await ports.exec.run(process.execPath, args, project.cwd, {
    maxBuffer: CHILD_CHECK_OUTPUT_LIMIT,
  });
  const detail = output.stderr.trim();
  if (output.code !== 0 && output.code !== 1) return failed(output.code, detail);
  const parsed = await attempt(() => {
    const value: unknown = JSON.parse(output.stdout);
    return value;
  });
  if (!parsed.ok || !isFindings(parsed.value)) {
    return failed(output.code, detail === '' ? NOT_FINDINGS_DETAIL : detail);
  }
  return resultOf(parsed.value);
};
