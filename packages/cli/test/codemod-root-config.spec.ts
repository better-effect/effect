/*
Feature: codemod leaves project files that do not use Effect alone, even when tsconfig does not cover them (T-1281, e2e re-run #9)
  As the migration CLI
  I want a root bundler or test config that tsconfig leaves out to be passed over when it has nothing to migrate
  So that upgrade does not die with exit 7 on a parse error of a file the codemod had no business reading

  Background:
    Given a real project whose tsconfig includes only src
    And src/app.ts imports effect and uses a migratable call
    And rslib.config.ts sits at the project root, outside the tsconfig include

  @T-1281
  Scenario: a root config without Effect imports is never parsed and stays byte for byte
    Given rslib.config.ts imports only from @rslib/core
    When the codemod runs over src/app.ts and rslib.config.ts
    Then there are no errors
    And src/app.ts is migrated
    And rslib.config.ts is unchanged

  @T-1281
  Scenario: an Effect-importing file outside tsconfig is still reported, not silently skipped
    Given extra.config.ts at the root imports from effect
    When the codemod runs over src/app.ts and extra.config.ts
    Then the errors name extra.config.ts

  @T-1281
  Scenario: a file that does not exist is reported while the config is still passed over
    Given the file list names rslib.config.ts and missing.config.ts, and missing.config.ts is absent
    When the codemod runs
    Then the errors name only missing.config.ts

  @T-1281
  Scenario: a file that cannot be read is passed over without a crash
    Given the file system fails to read rslib.config.ts
    When the codemod runs over src/app.ts and rslib.config.ts
    Then nothing is thrown
    And src/app.ts is migrated

Unit tests are generated from this BDD description.
*/
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import type { Fs, Ports } from '../src/ports.ts';
import {
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';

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

const project = (extra: Readonly<Record<string, string>>): Promise<string> =>
  makeProject({ 'tsconfig.json': SRC_ONLY_TSCONFIG, 'src/app.ts': APP, ...extra });

describe('codemod with root files outside tsconfig', () => {
  it('[T-1281] a root config without Effect imports is never parsed and stays byte for byte', async () => {
    const dir = await project({ 'rslib.config.ts': RSLIB_CONFIG });
    const result = await runCodemod(
      { cwd: dir, files: ['src/app.ts', 'rslib.config.ts'], plugin: await loadRealPlugin() },
      realPorts,
    );
    expect(result.errors).toEqual([]);
    expect(result.changedFiles).toContain('src/app.ts');
    expect(await readFileText(dir, 'src/app.ts')).not.toBe(APP);
    expect(await readFileText(dir, 'rslib.config.ts')).toBe(RSLIB_CONFIG);
  });

  it('[T-1281] an Effect-importing file outside tsconfig is still reported, not silently skipped', async () => {
    const dir = await project({ 'extra.config.ts': EFFECT_CONFIG });
    const result = await runCodemod(
      { cwd: dir, files: ['src/app.ts', 'extra.config.ts'], plugin: await loadRealPlugin() },
      realPorts,
    );
    expect(result.errors.map((error) => error.file)).toEqual(['extra.config.ts']);
  });

  it('[T-1281] a file that does not exist is reported while the config is still passed over', async () => {
    const dir = await project({ 'rslib.config.ts': RSLIB_CONFIG });
    const result = await runCodemod(
      {
        cwd: dir,
        files: ['rslib.config.ts', 'missing.config.ts'],
        plugin: await loadRealPlugin(),
      },
      realPorts,
    );
    expect(result.errors.map((error) => error.file)).toEqual(['missing.config.ts']);
  });

  it('[T-1281] a file that cannot be read is passed over without a crash', async () => {
    const dir = await project({ 'rslib.config.ts': RSLIB_CONFIG });
    const fs: Fs = {
      ...realPorts.fs,
      readText: (path) =>
        path.endsWith('rslib.config.ts')
          ? Promise.reject(new Error(`EACCES: ${path}`))
          : realPorts.fs.readText(path),
    };
    const ports: Ports = { ...realPorts, fs };
    const result = await runCodemod(
      { cwd: dir, files: ['src/app.ts', 'rslib.config.ts'], plugin: await loadRealPlugin() },
      ports,
    );
    expect(result.errors).toEqual([]);
    expect(await readFileText(dir, 'src/app.ts')).not.toBe(APP);
  });
});
