import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { redundantInputs, watches } from './support/nx-input-coverage.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const ROOT = '{workspaceRoot}';
const WORKFLOW_DIRECTORY = '.github/workflows';
const REQUIRED: readonly string[] = [
  'default',
  '{workspaceRoot}/packages/**/*',
  '{workspaceRoot}/docs/**/*',
  '{workspaceRoot}/pnpm-lock.yaml',
];

type Json = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readJson(relative: string): Json {
  const parsed: unknown = JSON.parse(readFileSync(path.join(REPO_ROOT, relative), 'utf8'));
  if (!isRecord(parsed)) assert.fail(`${relative} is not a JSON object`);
  return parsed;
}

function field(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

function inputsOf(target: unknown): readonly unknown[] | undefined {
  const inputs = field(target, 'inputs');
  return Array.isArray(inputs) ? inputs.map((entry: unknown) => entry) : undefined;
}

function missing(inputs: readonly unknown[]): readonly string[] {
  return REQUIRED.filter((entry) => !inputs.includes(entry));
}

const toolsTest = field(field(readJson('tools/project.json'), 'targets'), 'test');
const defaultTest = field(field(readJson('nx.json'), 'targetDefaults'), 'test');
const cliTest = field(field(readJson('packages/cli/project.json'), 'targets'), 'test');
const lintTest = field(field(readJson('packages/lint/project.json'), 'targets'), 'test');

describe('[nx-inputs] tools:test cache inputs', () => {
  it('[nx-inputs] every test input list tracks both color environment variables', () => {
    const inputLists = [
      inputsOf(defaultTest),
      inputsOf(toolsTest),
      inputsOf(cliTest),
      inputsOf(lintTest),
    ];
    for (const inputs of inputLists) {
      expect(inputs).toBeDefined();
      expect(inputs).toEqual(expect.arrayContaining([{ env: 'FORCE_COLOR' }, { env: 'NO_COLOR' }]));
    }
  });

  it('[nx-inputs] the effective tools:test inputs cover every path the tools specs read', () => {
    const effective = inputsOf(toolsTest) ?? inputsOf(defaultTest) ?? [];
    expect(missing(effective)).toStrictEqual([]);
  });

  it('[nx-inputs] the nx.json targetDefaults.test inputs alone miss those paths', () => {
    expect(missing(inputsOf(defaultTest) ?? [])).toStrictEqual([
      '{workspaceRoot}/packages/**/*',
      '{workspaceRoot}/docs/**/*',
      '{workspaceRoot}/pnpm-lock.yaml',
    ]);
  });

  it('[nx-inputs] tools:test stays cacheable with a well-formed inputs list', () => {
    expect(field(toolsTest, 'cache')).not.toBe(false);
    const inputs = inputsOf(toolsTest) ?? [];
    expect(inputs.every((entry) => typeof entry === 'string' || isRecord(entry))).toBe(true);
  });

  it('[nx-inputs] [regression] the tools:test inputs watch every workflow file', () => {
    const inputs = inputsOf(toolsTest) ?? [];
    const files = readdirSync(path.join(REPO_ROOT, WORKFLOW_DIRECTORY));
    expect(files.length).toBeGreaterThan(0);
    expect(files.filter((file) => !watches(inputs, `${WORKFLOW_DIRECTORY}/${file}`))).toStrictEqual(
      [],
    );
  });

  it('[nx-inputs] no tools:test input is covered by another one', () => {
    expect(redundantInputs(inputsOf(toolsTest) ?? [])).toStrictEqual([]);
  });

  it('[nx-inputs] [regression] a workflow file outside every input is not watched', () => {
    const inputs = ['default', `${ROOT}/packages/**/*`, `${ROOT}/.github/workflows/ci.yml`];
    expect(watches(inputs, '.github/workflows/ci.yml')).toBe(true);
    expect(watches(inputs, '.github/workflows/merge-queue.yml')).toBe(false);
    expect(watches(['default', { fileset: 'x' }], '.github/workflows/ci.yml')).toBe(false);
  });

  it('[nx-inputs] [regression] a literal inside a glob and a repeated entry are redundant', () => {
    const glob = `${ROOT}/.github/workflows/**/*`;
    const literal = `${ROOT}/.github/workflows/ci.yml`;
    expect(redundantInputs([glob, literal])).toStrictEqual([literal]);
    expect(redundantInputs([literal, literal])).toStrictEqual([literal, literal]);
  });

  it('[nx-inputs] [regression] named inputs, objects and unrelated paths are not redundant', () => {
    const inputs = ['default', '^production', { env: 'CI' }, `${ROOT}/packages/**/*`];
    expect(redundantInputs([...inputs, `${ROOT}/docs/**/*`, `${ROOT}/nx.json`])).toStrictEqual([]);
  });

  it('[nx-inputs] [regression] one star stays in its folder and a dot is a plain dot', () => {
    const inputs = [`${ROOT}/.husky/*`, `${ROOT}/**/tsconfig*.json`];
    expect(watches(inputs, '.husky/pre-push')).toBe(true);
    expect(watches(inputs, '.husky/helpers/run')).toBe(false);
    expect(watches(inputs, 'tsconfig.base.json')).toBe(true);
    expect(watches(inputs, 'packages/core/tsconfig.json')).toBe(true);
    expect(watches(inputs, 'packages/core/tsconfigXjson')).toBe(false);
  });
});
