import { afterAll, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { valueOfOp } from './support/op-value.ts';
import { coreProject, diagnosticsOf } from './support/named-error-fixtures.ts';
import {
  cleanupProjects,
  loadRealPlugin,
  readFileText,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';

afterAll(cleanupProjects);

const FILE = 'src/a.ts';
const SOURCE = [
  "import { Duration } from 'effect';",
  'declare const a: number;',
  'declare const b: number;',
  'export const ready = 5_000;',
  "export const timeout = Duration['seconds'](a + b);",
  '',
].join('\n');
const MIGRATED = [
  'declare const a: number;',
  'declare const b: number;',
  'export const ready = 5_000;',
  'export const timeout = (a + b) * 1_000;',
].join('\n');

it(
  '[CME-22] the codemod rewrites a computed duration read and drops the Effect import',
  async () => {
    const dir = await coreProject({ [FILE]: SOURCE });
    const options = { cwd: dir, files: [FILE], plugin: await loadRealPlugin() };
    expect((await valueOfOp(runCodemod(options, realPorts))).errors).toStrictEqual([]);
    const first = await readFileText(dir, FILE);
    expect(first.trim()).toBe(MIGRATED);
    expect(diagnosticsOf(dir, FILE)).toStrictEqual([]);
    expect((await valueOfOp(runCodemod(options, realPorts))).errors).toStrictEqual([]);
    expect(await readFileText(dir, FILE)).toBe(first);
  },
  PIPELINE_TEST_TIMEOUT_MS,
);
