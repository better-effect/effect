import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import type { Fs, Ports } from '../src/ports.ts';
import {
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

afterAll(cleanupProjects);

const SRC_ONLY_TSCONFIG = JSON.stringify({
  compilerOptions: {
    target: 'es2023',
    module: 'nodenext',
    moduleResolution: 'nodenext',
    types: [],
    strict: true,
    noEmit: true,
    allowImportingTsExtensions: true,
    skipLibCheck: true,
  },
  include: ['src'],
});

const APP = [
  "import { Effect } from 'effect';",
  '',
  'export const main = () => Effect.runPromise(Effect.succeed(1));',
  '',
].join('\n');

const RSLIB_CONFIG = [
  "import { defineConfig } from '@rslib/core';",
  '',
  "export default defineConfig({ lib: [{ format: 'esm' }] });",
  '',
].join('\n');

const EFFECT_CONFIG = [
  "import { Effect } from 'effect';",
  '',
  'export default Effect.succeed(1);',
  '',
].join('\n');

const project = async (extra: Readonly<Record<string, string>>): Promise<string> =>
  makeProject({ 'tsconfig.json': SRC_ONLY_TSCONFIG, 'src/app.ts': APP, ...extra });

describe('codemod with root files outside tsconfig', () => {
  it(
    '[T-1281] a root config without Effect imports is never parsed and stays byte for byte',
    async () => {
      const dir = await project({ 'rslib.config.ts': RSLIB_CONFIG });
      const result = await promiseOfOp(
        runCodemod(
          { cwd: dir, files: ['src/app.ts', 'rslib.config.ts'], plugin: await loadRealPlugin() },
          realPorts,
        ),
      );
      expect(result.errors).toStrictEqual([]);
      expect(result.changedFiles).toContain('src/app.ts');
      expect(await readFileText(dir, 'src/app.ts')).not.toBe(APP);
      expect(await readFileText(dir, 'rslib.config.ts')).toBe(RSLIB_CONFIG);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1281] an Effect-importing file outside tsconfig is still reported, not silently skipped',
    async () => {
      const dir = await project({ 'extra.config.ts': EFFECT_CONFIG });
      const result = await promiseOfOp(
        runCodemod(
          { cwd: dir, files: ['src/app.ts', 'extra.config.ts'], plugin: await loadRealPlugin() },
          realPorts,
        ),
      );
      expect(result.errors.map((error) => error.file)).toStrictEqual(['extra.config.ts']);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1281] a file that does not exist is reported while the config is still passed over',
    async () => {
      const dir = await project({ 'rslib.config.ts': RSLIB_CONFIG });
      const result = await promiseOfOp(
        runCodemod(
          {
            cwd: dir,
            files: ['rslib.config.ts', 'missing.config.ts'],
            plugin: await loadRealPlugin(),
          },
          realPorts,
        ),
      );
      expect(result.errors.map((error) => error.file)).toStrictEqual(['missing.config.ts']);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[T-1281] a file that cannot be read is passed over without a crash',
    async () => {
      const dir = await project({ 'rslib.config.ts': RSLIB_CONFIG });
      const fs: Fs = {
        ...realPorts.fs,
        readText: async (path) =>
          path.endsWith('rslib.config.ts')
            ? Promise.reject(new Error(`EACCES: ${path}`))
            : realPorts.fs.readText(path),
      };
      const ports: Ports = { ...realPorts, fs };
      const result = await promiseOfOp(
        runCodemod(
          { cwd: dir, files: ['src/app.ts', 'rslib.config.ts'], plugin: await loadRealPlugin() },
          ports,
        ),
      );
      expect(result.errors).toStrictEqual([]);
      expect(await readFileText(dir, 'src/app.ts')).not.toBe(APP);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
