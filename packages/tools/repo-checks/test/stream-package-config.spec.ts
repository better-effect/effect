import assert from 'node:assert/strict';
import { globSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';
import { runNode } from '../../../kernel/test/support/node-child.ts';
import { expandInputs, watches } from './support/nx-input-coverage.ts';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const STREAM = 'packages/stream';
const BUILD_CONFIG = 'rslib.config.ts';
const TEST_CONFIG = 'rstest.config.ts';
const BUILD_LIBRARY = 'tools/rslib/library.json';
const TEST_LIBRARY = 'tools/rstest/library.json';
const LOWERED_USING = 'tools/rslib/lowered-using.json';

type JSONValue = Readonly<Record<string, unknown>>;

function readJSON(relative: string): JSONValue {
  const parsed: unknown = JSON.parse(readFileSync(path.join(ROOT, relative), 'utf8'));
  assert(isRecord(parsed), `${relative} is not a JSON object`);
  return parsed;
}

function recordOf(value: unknown): JSONValue {
  return isRecord(value) ? value : {};
}

function listOf(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value.map((entry: unknown) => entry) : [];
}

function inputsOf(target: string): readonly unknown[] {
  const nx = readJSON('nx.json');
  const project = readJSON(`${STREAM}/project.json`);
  const own = recordOf(recordOf(project['targets'])[target])['inputs'];
  const byDefault = recordOf(recordOf(nx['targetDefaults'])[target])['inputs'];
  const named = { ...recordOf(nx['namedInputs']), ...recordOf(project['namedInputs']) };
  return expandInputs(listOf(own ?? byDefault), named);
}

function loadedConfig(name: string): JSONValue {
  const url = JSON.stringify(pathToFileURL(path.join(ROOT, STREAM, name)).href);
  const script = `process.stdout.write(JSON.stringify((await import(${url})).default));`;
  const child = runNode(['--input-type=module', '--eval', script]);
  assert.equal(child.status, 0, child.stderr);
  const parsed: unknown = JSON.parse(child.stdout);
  assert(isRecord(parsed), `${name} exports no config object`);
  return parsed;
}

const importOf = (library: string): string =>
  `import library from '../../${library}' with { type: 'json' };`;

describe('the shared package config of packages/stream', () => {
  it.each([
    [BUILD_CONFIG, BUILD_LIBRARY],
    [TEST_CONFIG, TEST_LIBRARY],
  ])('[SPC-01] %s imports its shared options from %s', (config, library) => {
    const text = readFileSync(path.join(ROOT, STREAM, config), 'utf8');
    expect(text).toContain(importOf(library));
  });

  it('[SPC-02] both shared files are cache inputs of the build and of the tests', () => {
    const unwatched = ['build', 'test'].flatMap((target) =>
      [BUILD_LIBRARY, TEST_LIBRARY]
        .filter((library) => !watches(inputsOf(target), library))
        .map((library) => `${target}: ${library}`),
    );
    expect(unwatched).toStrictEqual([]);
  });

  it('[SPC-03] [regression] the loaded configs keep their effective options', () => {
    expect(loadedConfig(BUILD_CONFIG)).toStrictEqual({
      lib: [{ format: 'esm', syntax: 'es2022', bundle: false, dts: { bundle: false } }],
      source: {
        entry: { index: ['./src/**/*.ts'] },
        tsconfigPath: './tsconfig.dts.json',
        define: readJSON(LOWERED_USING),
      },
      output: { target: 'node', distPath: { root: './dist' }, cleanDistPath: true },
    });
    const tests = loadedConfig(TEST_CONFIG);
    expect(tests['testEnvironment']).toBe('node');
    expect(tests['resolve']).toStrictEqual({
      conditionNames: ['@better-effect/source', 'import', 'default'],
    });
  });

  it('[SPC-04] [regression] the include of the test config finds each spec file', () => {
    const cwd = path.join(ROOT, STREAM);
    const include = listOf(loadedConfig(TEST_CONFIG)['include']).map(String);
    const specs = readdirSync(path.join(cwd, 'test'), { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.spec.ts'))
      .map((file) => path.join('test', file));
    expect(specs).not.toHaveLength(0);
    expect(globSync(include, { cwd }).toSorted()).toStrictEqual(specs.toSorted());
  });
});
