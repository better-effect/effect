import { describe, expect, it } from '@rstest/core';
import { panic } from '../../kernel/src/panic.ts';
import { runNode } from '../../kernel/test/support/node-child.ts';

const CORE_ROOT = new URL('..', import.meta.url).pathname;
const PROBE = `${CORE_ROOT}/test/fixtures/live-combinators-probe.ts`;

interface ProbeOutput {
  readonly resolved: string;
  readonly held: readonly unknown[];
  readonly afterFirst: readonly unknown[];
  readonly result: unknown;
  readonly after: readonly unknown[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isProbeOutput(value: unknown): value is ProbeOutput {
  return (
    isRecord(value) &&
    typeof value['resolved'] === 'string' &&
    Array.isArray(value['held']) &&
    Array.isArray(value['afterFirst']) &&
    Array.isArray(value['after'])
  );
}

function field(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

function probe(scenario: string): ProbeOutput {
  const child = runNode([
    '--conditions=development',
    '--conditions=@better-effect/source',
    PROBE,
    scenario,
  ]);
  if (child.status !== 0) panic(new Error(child.stderr));
  const parsed: unknown = JSON.parse(child.stdout.trim());
  expect(isProbeOutput(parsed)).toBe(true);
  if (!isProbeOutput(parsed)) panic(new TypeError('probe output has an invalid shape'));
  return parsed;
}

function names(records: readonly unknown[]): readonly unknown[] {
  return records.map((record) => field(record, 'name'));
}

function numericKey(value: unknown): unknown {
  expect(typeof value).toBe('number');
  return value;
}

function checkChildren(scenario: 'all' | 'race' | 'any'): ProbeOutput {
  const output = probe(scenario);
  expect(names(output.held)).toStrictEqual(['outer', 'first', 'second']);
  const outerKey = numericKey(field(output.held[0], 'id'));
  const children = output.held.slice(1);
  expect(children).toHaveLength(2);
  for (const child of children) {
    expect(field(child, 'parent')).toBe(outerKey);
    expect(field(child, 'parentName')).toBe('outer');
  }
  expect(names(output.afterFirst)).toStrictEqual(['outer', 'second']);
  const remainingChildren = output.afterFirst.filter((record) => field(record, 'name') !== 'outer');
  for (const child of remainingChildren) {
    expect(field(child, 'name')).toBe('second');
    expect(field(child, 'parent')).toBe(outerKey);
    expect(field(child, 'parentName')).toBe('outer');
  }
  expect(output.after).toStrictEqual([]);
  expect(field(output.result, 'kind')).toBe('ok');
  return output;
}

describe('live registry children under core combinators', () => {
  it('[LVR-14] records children of all and removes them after completion', () => {
    const output = checkChildren('all');
    expect(output.resolved).toMatch(/kernel\/src\/internal\/live-registry\.ts$/u);
  });

  it('[LVR-15] keeps the race loser until its held body ends', () => {
    expect(field(checkChildren('race').result, 'kind')).toBe('ok');
  });

  it('[LVR-16] keeps the any loser until its held body ends', () => {
    expect(field(checkChildren('any').result, 'kind')).toBe('ok');
  });

  it('[LVR-17] records a timeout child under its caller', () => {
    const output = probe('timeout');
    expect(names(output.held)).toStrictEqual(['outer', 'first']);
    expect(field(output.held[1], 'parent')).toBe(numericKey(field(output.held[0], 'id')));
    expect(field(output.held[1], 'parentName')).toBe('outer');
    expect(names(output.afterFirst)).not.toContain('first');
    expect(output.after).toStrictEqual([]);
    expect(field(output.result, 'kind')).toBe('ok');
  });
});
