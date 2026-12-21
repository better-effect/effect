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

function checkChildren(scenario: string, count: number): ProbeOutput {
  const output = probe(scenario);
  const children = output.held.filter((record) => field(record, 'name') !== 'outer');
  expect(children).toHaveLength(count);
  for (const child of children) {
    expect(field(child, 'parentName')).toBe('outer');
  }
  expect(output.after).toStrictEqual([]);
  expect(field(output.result, 'kind')).toBe('ok');
  return output;
}

describe('live registry children under core combinators', () => {
  it('[LVR-14] records children of all and removes them after completion', () => {
    const output = probe('all');
    expect(output.resolved).toMatch(/kernel\/src\/internal\/live-registry\.ts$/u);
    expect(output.held.filter((record) => field(record, 'parentName') === 'outer')).toHaveLength(2);
    expect(output.afterFirst.filter((record) => field(record, 'name') === 'second')).toHaveLength(
      1,
    );
    expect(output.after).toStrictEqual([]);
    expect(field(output.result, 'kind')).toBe('ok');
  });

  it('[LVR-15] keeps the race loser until its held body ends', () => {
    const output = probe('race');
    expect(output.afterFirst.filter((record) => field(record, 'name') === 'second')).toHaveLength(
      1,
    );
    expect(output.after).toStrictEqual([]);
    expect(field(output.result, 'kind')).toBe('ok');
  });

  it('[LVR-16] keeps the any loser until its held body ends', () => {
    const output = probe('any');
    expect(output.afterFirst.filter((record) => field(record, 'name') === 'second')).toHaveLength(
      1,
    );
    expect(output.after).toStrictEqual([]);
    expect(field(output.result, 'kind')).toBe('ok');
  });

  it('[LVR-17] records a timeout child under its caller', () => {
    const output = checkChildren('timeout', 1);
    expect(output.after).toStrictEqual([]);
  });
});
