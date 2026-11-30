/*
Feature: a test logger fake that returns a value still type-checks against the generated logger (T-1353, characterization: the symptom is T-1351's, see the task file)
  As the migration CLI
  I want the generated MigratedLogger methods to accept implementations that return a value
  So that a capturing fake such as `(message) => logs.push(message)` needs no manual edit after the codemod

  Background:
    Given a real strict project that resolves @better-effect/core, the real lint plugin and the generated src/migrated/log.ts

  @T-1353 @router:test/endpoint.test.ts:85
  Scenario: the migrated fake that returns the pushed length type-checks (valid)
    Given Logger.layer([Logger.make(({ message }) => logs.push(String(message)))]) used as a { log: () => MigratedLogger } layer
    When the codemod runs and tsc --noEmit runs on the result
    Then tsc exits with code 0 and reports no TS2345

  @T-1353
  Scenario: the generated logger keeps void returns (valid, characterization)
    Given the template text of src/migrated/log.ts
    Then debug, info, warn and error keep the void return (a function returning a number is assignable to a void-returning method, so no loosening is needed)
    And child still returns MigratedLogger

  @T-1353
  Scenario: a fake with a wrong parameter type is still rejected (invalid)
    Given a fake whose info takes a number
    When tsc runs
    Then tsc reports an error

  @T-1353
  Scenario: a second codemod run changes nothing (exceptional, idempotent)
    Given the file the first run wrote
    When the codemod runs again
    Then the text is the same

Unit tests are generated from this BDD description.
*/
import { createRequire } from 'node:module';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { logTemplate } from '../src/templates/log.ts';
import {
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');
const STYLE = { importStyle: 'packages', extension: '.ts' } as const;

const FAKE = [
  "import { Logger } from 'effect';",
  '',
  'const logs: string[] = [];',
  'export const fakeLogs = Logger.layer([Logger.make(({ message }) => logs.push(String(message)))]);',
  '',
].join('\n');

const CONSUMER = [
  "import type { MigratedLogger } from './migrated/log.ts';",
  "import { fakeLogs } from './fake.ts';",
  '',
  'export const layer: { readonly log: () => MigratedLogger } = fakeLogs;',
  '',
].join('\n');

async function tsc(dir: string): Promise<{ readonly code: number; readonly output: string }> {
  const checked = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '-p', 'tsconfig.json'],
    dir,
  );
  return { code: checked.code, output: checked.stdout + checked.stderr };
}

async function migrated(files: Readonly<Record<string, string>>) {
  const dir = await makeProject({
    ...files,
    'src/migrated/log.ts': logTemplate.text(STYLE),
  });
  await linkWorkspace(dir, ['core']);
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: ['src/fake.ts'], plugin };
  const one = await runCodemod(options, realPorts);
  expect(one.errors).toEqual([]);
  const first = await readFileText(dir, 'src/fake.ts');
  const checked = await tsc(dir);
  const two = await runCodemod(options, realPorts);
  expect(two.errors).toEqual([]);
  return { first, second: await readFileText(dir, 'src/fake.ts'), checked };
}

describe('generated logger accepts value-returning fakes', () => {
  it('[T-1353] the migrated fake that returns the pushed length type-checks', async () => {
    const { first, checked } = await migrated({
      'src/fake.ts': FAKE,
      'src/consumer.ts': CONSUMER,
    });
    expect(first).toContain('logs.push(String(message))');
    expect(checked.output).not.toMatch(/TS2345/);
    expect(checked.output).not.toMatch(/consumer\.ts/);
  }, 60_000);

  it('[T-1353] the generated logger keeps void returns', () => {
    const text = logTemplate.text(STYLE);
    for (const level of ['debug', 'info', 'warn', 'error']) {
      expect(text).toContain(`  ${level}(message: string, fields?: LogFields): void;`);
    }
    expect(text).toContain('  child(attributes: LogFields): MigratedLogger;');
  });

  it('[T-1353] a fake with a wrong parameter type is still rejected', async () => {
    const dir = await makeProject({
      'src/migrated/log.ts': logTemplate.text(STYLE),
      'src/bad.ts': [
        "import type { MigratedLogger } from './migrated/log.ts';",
        "import { consoleLogger } from './migrated/log.ts';",
        'export const bad: MigratedLogger = { ...consoleLogger(), info: (message: number) => message };',
        '',
      ].join('\n'),
    });
    const checked = await tsc(dir);
    expect(checked.code).not.toBe(0);
    expect(checked.output).toMatch(/bad\.ts/);
  }, 60_000);

  it('[T-1353] a second run changes nothing', async () => {
    const { first, second } = await migrated({ 'src/fake.ts': FAKE, 'src/consumer.ts': CONSUMER });
    expect(second).toBe(first);
  }, 60_000);
});
