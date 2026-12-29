import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { MODULE_STATE_ARGS } from './support/lint-rules-targets.ts';

const WORKSPACE = path.resolve(import.meta.dirname, '../../../../..');
const SCRIPT = path.join(WORKSPACE, 'packages/tools/lint-rules/src/module-state-report.ts');
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const EXCLUDED_PACKAGES: readonly string[] = Object.freeze(['cli', 'lint']);
const ALLOWED_FILE = 'packages/kernel/src/internal/invoke.ts';
const ALLOWED_ID = 'moduleLet';
const ALLOWED_NAME = 'depth';
const REPORT_TIMEOUT_MS = 120_000;

function isAllowed(line: string): boolean {
  const [site, id] = line.split(' ');
  if (site === undefined || id !== ALLOWED_ID) return false;
  const [file, lineNumber, column] = site.split(':');
  if (file !== ALLOWED_FILE || lineNumber === undefined || column === undefined) return false;
  const sourceLines = readFileSync(path.join(WORKSPACE, file), 'utf8').split('\n');
  const sourceLine = sourceLines[Number(lineNumber) - 1];
  return sourceLine?.slice(Number(column) - 1).startsWith(ALLOWED_NAME) ?? false;
}

describe('tools/module-state-sweep', () => {
  it(
    '[MW-01] packages outside cli and lint have no module state finding except depth',
    () => {
      const { status, stdout } = spawnSync(
        process.execPath,
        [SOURCE_CONDITION, SCRIPT, ...MODULE_STATE_ARGS, '--root', WORKSPACE],
        { cwd: WORKSPACE, encoding: 'utf8' },
      );
      expect(status).toBe(0);
      expect(stdout).toContain('total: ');
      const findings = stdout
        .split('\n')
        .filter((line) => line.startsWith('packages/'))
        .filter((line) => {
          const packageName = line.slice('packages/'.length).split('/')[0];
          return packageName !== undefined && !EXCLUDED_PACKAGES.includes(packageName);
        });
      const allowed = findings.filter(isAllowed);
      const unexpected = findings.filter((line) => !isAllowed(line));
      expect(unexpected).toEqual([]);
      expect(allowed.length).toBeLessThanOrEqual(1);
    },
    REPORT_TIMEOUT_MS,
  );
});
