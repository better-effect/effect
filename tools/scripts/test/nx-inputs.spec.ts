import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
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
  if (!isRecord(parsed)) throw new Error(`${relative} is not a JSON object`);
  return parsed;
}

function field(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

function inputsOf(target: unknown): readonly unknown[] | undefined {
  const inputs = field(target, 'inputs');
  return Array.isArray(inputs) ? (inputs as readonly unknown[]) : undefined;
}

function missing(inputs: readonly unknown[]): readonly string[] {
  return REQUIRED.filter((entry) => !inputs.includes(entry));
}

const toolsTest = field(field(readJson('tools/project.json'), 'targets'), 'test');
const defaultTest = field(field(readJson('nx.json'), 'targetDefaults'), 'test');

describe('[nx-inputs] tools:test cache inputs', () => {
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
});
