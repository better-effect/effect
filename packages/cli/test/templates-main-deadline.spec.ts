import { spawnSync } from 'node:child_process';
import { afterAll, describe, expect, it } from '@rstest/core';
import { TEMPLATES } from '../src/generate.ts';
import {
  cleanupProjects,
  linkWorkspace,
  makeProject,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';

const PROGRAM = [
  "import { op } from '@better-effect/core';",
  "import { runMain } from '../airlocks/main.ts';",
  'const pending = new Promise<never>(() => {});',
  "const work = op('stuck')(async () => pending);",
  'const keepAlive = setInterval(() => {}, 1_000);',
  "setTimeout(() => process.emit('SIGTERM'), 25);",
  'await runMain(work, { exitTimeout: 100, report: (result) => console.log(result.kind) });',
  'clearInterval(keepAlive);',
  "console.log('continued');",
].join('\n');

afterAll(cleanupProjects);

describe('the generated process main deadline', () => {
  it(
    '[CG-10] [regression] an unresponsive op ends with a defect when shutdown exceeds the deadline',
    async () => {
      const main = TEMPLATES['airlocks/main.ts'];
      const dir = await makeProject({
        'package.json': JSON.stringify({ name: 'fixture', type: 'module' }),
        [main.path]: main.text({ importStyle: 'packages', extension: '.ts' }),
        'src/main.ts': PROGRAM,
      });
      await linkWorkspace(dir, ['core']);
      const result = spawnSync(
        process.execPath,
        ['--conditions=@better-effect/source', 'src/main.ts'],
        { cwd: dir, encoding: 'utf8', timeout: PIPELINE_TEST_TIMEOUT_MS, killSignal: 'SIGKILL' },
      );
      expect([result.status, result.signal, result.stdout]).toStrictEqual([1, null, 'defect\n']);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
