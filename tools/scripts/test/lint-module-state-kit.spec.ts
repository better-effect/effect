import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const WORKSPACE = path.resolve(import.meta.dirname, '../../..');
const SCRIPT = path.join(WORKSPACE, 'tools/scripts/module-state-report.ts');
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const LINT_SOURCE = 'packages/lint/src/';
const NOT_SWEPT_YET: readonly string[] = Object.freeze([
  'rules/',
  'catalogue',
  'mapping',
  'presets.ts:',
]);
const REPORT_TIMEOUT_MS = 120_000;

describe('tools/lint-module-state-kit', () => {
  it(
    '[MS-01] the module-state report names no file of the lint package outside the files not swept yet',
    () => {
      const { status, stdout } = spawnSync(
        process.execPath,
        [SOURCE_CONDITION, SCRIPT, '--root', WORKSPACE],
        { cwd: WORKSPACE, encoding: 'utf8' },
      );
      expect(status).toBe(0);
      expect(stdout).toContain('total: ');
      const outside = stdout
        .split('\n')
        .filter((line) => line.startsWith(LINT_SOURCE))
        .map((line) => line.slice(LINT_SOURCE.length))
        .filter((rest) => !NOT_SWEPT_YET.some((prefix) => rest.startsWith(prefix)));
      expect(outside).toStrictEqual([]);
    },
    REPORT_TIMEOUT_MS,
  );
});
