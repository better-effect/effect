import { afterAll, describe, expect, it } from '@rstest/core';
import { runCheckCommand } from '../src/check.ts';
import type { Ports } from '../src/ports.ts';
import {
  FIXTURE_TSCONFIG,
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

const RULE = '@better-effect/explicit-return-type';
const PACKAGE = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0' },
});
const ALLOW_JS_CONFIG = FIXTURE_TSCONFIG.replace('"strict":true', '"strict":true,"allowJs":true');

const COUNT_SOURCE = 'export function count() {\n  return 1;\n}\n';
const COUNT_FIXED = 'export function count(): number {\n  return 1;\n}\n';
const POINT_SOURCE = 'export function point() {\n  return { x: 1, y: 2 };\n}\n';

const quiet: Ports = {
  ...realPorts,
  exec: { run: async () => Promise.resolve({ code: 0, stdout: '', stderr: '' }) },
};

async function fixLines(dir: string): Promise<readonly string[]> {
  const outcome = await valueOfOp(
    runCheckCommand(['--fix', '--yes'], await projectInfo(dir), quiet),
  );
  return outcome.lines;
}

afterAll(cleanupProjects);

describe('check --fix: return types', () => {
  it(
    '[CFT-01] writes the inferred return type of an exported function into a .ts file',
    async () => {
      const dir = await makeProject({ 'package.json': PACKAGE, 'src/count.ts': COUNT_SOURCE });

      const printed = await fixLines(dir);

      expect(await readFileText(dir, 'src/count.ts')).toBe(COUNT_FIXED);
      expect(printed[0]).toBe('fixed: src/count.ts (lint)');
      expect(printed.join('\n')).not.toContain(RULE);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[CFT-02] [regression] leaves an inline object type and a .js function unchanged and reports both',
    async () => {
      const dir = await makeProject({
        'package.json': PACKAGE,
        'tsconfig.json': ALLOW_JS_CONFIG,
        'src/point.ts': POINT_SOURCE,
        'src/count.js': COUNT_SOURCE,
      });

      const printed = (await fixLines(dir)).join('\n');

      expect(await readFileText(dir, 'src/point.ts')).toBe(POINT_SOURCE);
      expect(await readFileText(dir, 'src/count.js')).toBe(COUNT_SOURCE);
      expect(printed).toContain(`src/point.ts:1: ${RULE}`);
      expect(printed).toContain(`src/count.js:1: ${RULE}`);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
