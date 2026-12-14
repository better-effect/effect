import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import {
  cleanupProjects,
  failingWritePorts,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

const BROKEN_SOURCE = ["import { Effect } from 'effect';", 'export const broken = (;', ''].join(
  '\n',
);

const MIGRATABLE_SOURCE = [
  "import { Effect } from 'effect';",
  'export const plain = () => Effect.runPromise(Effect.succeed(1));',
  '',
].join('\n');

const PARSE_FAILURE = Object.freeze(/^Parsing error: .+ \(2:\d+\)$/u);

const WRITE_FAILURE = Object.freeze(/(disk full|rename failed): /u);

afterAll(cleanupProjects);

describe('codemod failure messages', () => {
  it(
    '[regression] [codemod-fail-1] a listed file that does not exist is reported as file not found',
    async () => {
      const dir = await makeProject({});
      const plugin = await loadRealPlugin();
      const result = await promiseOfOp(
        runCodemod({ cwd: dir, files: ['src/gone.ts'], plugin }, realPorts),
      );
      expect(result.errors).toStrictEqual([
        { file: 'src/gone.ts', message: 'file not found: src/gone.ts' },
      ]);
      expect(result.changedFiles).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[regression] [codemod-fail-2] a file that uses Effect and does not parse is reported with its position',
    async () => {
      const dir = await makeProject({ 'src/broken.ts': BROKEN_SOURCE });
      const plugin = await loadRealPlugin();
      const result = await promiseOfOp(
        runCodemod({ cwd: dir, files: ['src/broken.ts'], plugin }, realPorts),
      );
      expect(result.errors.map((error) => error.file)).toStrictEqual(['src/broken.ts']);
      expect(result.errors[0]?.message).toMatch(PARSE_FAILURE);
      expect(result.changedFiles).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[regression] [codemod-fail-3] a failing write is reported with its own message and the file keeps its text',
    async () => {
      const dir = await makeProject({ 'src/a.ts': MIGRATABLE_SOURCE });
      const plugin = await loadRealPlugin();
      const ports = failingWritePorts((path) => path.includes('src/a.ts'));
      const result = await promiseOfOp(
        runCodemod({ cwd: dir, files: ['src/a.ts'], plugin }, ports),
      );
      expect(result.errors.map((error) => error.file)).toStrictEqual(['src/a.ts']);
      expect(result.errors[0]?.message).toMatch(WRITE_FAILURE);
      expect(await readFileText(dir, 'src/a.ts')).toBe(MIGRATABLE_SOURCE);
      expect(result.changedFiles).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
