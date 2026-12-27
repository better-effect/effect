import { createHash } from 'node:crypto';
import { describe, expect, it } from '@rstest/core';
import { coldStart } from '../src/bench/runtime.ts';
import { EXIT_PRIORITY, ExitCode } from '../src/index.ts';
import { launcherFor } from '../src/polish/launchers.ts';
import { fakeWorld } from './support/fake-ports.ts';

const STRAY_VALUE = 99;
const HARNESS_EXIT_CODE = 7;
const ENTRY_FILE = '/work/repo/dist/handler.js';

const COLD_START_PROGRAM = [
  "const { pathToFileURL } = await import('node:url');",
  'const [file, json] = process.argv.slice(1);',
  'const loaded = await import(pathToFileURL(file).href);',
  'await loaded.handler(JSON.parse(json), {});',
  'console.log(JSON.stringify({ coldStart: performance.now() }));',
].join('\n');

const PROMPT_HEAD = [
  'You are fixing findings reported by `better-effect check` in this repository.',
  'Fix as many of the findings below as you can, editing source files only.',
  'Rules: never weaken, skip, rename or delete a test or an assertion, never loosen a matcher,',
  'and never edit anything under the be-migration report folder.',
].join(' ');

const PROMPT = `${PROMPT_HEAD}\n\nRound 2. Findings:\nsrc/a.ts:1 first\nsrc/b.ts:2 second`;

const PROMPT_HASH = '04c5b6cca7c053b878bdaf6a834a6a1dfcaecaf0690813c67d9c0eb1d951b08e';

function isPlain(value: object): boolean {
  if (Array.isArray(value)) return true;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isVisited(value: unknown): value is object {
  if (typeof value === 'function') return true;
  return typeof value === 'object' && value !== null && isPlain(value);
}

function dataProperties(value: object): readonly (readonly [string, unknown])[] {
  return Reflect.ownKeys(value)
    .filter((key) => typeof value !== 'function' || key !== 'prototype')
    .map((key) => {
      const found: unknown = Reflect.getOwnPropertyDescriptor(value, key)?.value;
      return [String(key), found];
    });
}

function unfrozenPaths(value: unknown, at: string, seen: Set<object>): readonly string[] {
  if (!isVisited(value) || seen.has(value)) return [];
  seen.add(value);
  const below = dataProperties(value).flatMap(([key, found]) =>
    unfrozenPaths(found, `${at}.${key}`, seen),
  );
  return typeof value === 'function' || Object.isFrozen(value) ? below : [at, ...below];
}

describe('[module state]', () => {
  it('[CMS-01] every exported object and array is frozen (valid)', async () => {
    const probe = Object.assign((): string => 'probe', { table: { rows: ['row'] } });
    const declared = function declared(): string {
      return 'declared';
    };
    expect(unfrozenPaths(probe, 'probe', new Set<object>())).toStrictEqual([
      'probe.table',
      'probe.table.rows',
    ]);
    expect(Object.isFrozen(declared.prototype)).toBe(false);
    expect(unfrozenPaths(declared, 'declared', new Set<object>())).toStrictEqual([]);
    const exported: Readonly<Record<string, unknown>> = await import('../src/index.ts');
    expect(Object.keys(exported)).toContain('ExitCode');
    const seen = new Set<object>();
    const loose = Object.entries(exported).flatMap(([name, value]) =>
      unfrozenPaths(value, name, seen),
    );
    expect(loose).toStrictEqual([]);
  });

  it('[CMS-02] [regression] a write to an exported constant changes nothing (invalid)', () => {
    const [code, first] = [ExitCode.OK, EXIT_PRIORITY[0]];
    const wroteCode = Reflect.set(ExitCode, 'OK', STRAY_VALUE);
    const wroteFirst = Reflect.set(EXIT_PRIORITY, 0, STRAY_VALUE);
    try {
      expect([wroteCode, wroteFirst]).toStrictEqual([false, false]);
      expect(ExitCode.OK).toBe(0);
      expect(EXIT_PRIORITY[0]).toBe(ExitCode.INTERNAL);
    } finally {
      if (wroteCode) Reflect.set(ExitCode, 'OK', code);
      if (wroteFirst) Reflect.set(EXIT_PRIORITY, 0, first);
    }
  });

  it('[CMS-03] [regression] a cold start runs the same child program (valid)', async () => {
    const world = fakeWorld({
      exec: () => ({ code: 0, stdout: '{"coldStart": 12}\n', stderr: '' }),
    });
    await coldStart({ name: 'handler', file: ENTRY_FILE }, { id: 1 }, 1, world.ports);
    expect(world.execCalls.map((call) => call.args)).toStrictEqual([
      ['--input-type=module', '-e', COLD_START_PROGRAM, ENTRY_FILE, '{"id":1}'],
    ]);
  });

  it('[CMS-04] [regression] a harness that fails got the same prompt (exceptional)', async () => {
    const world = fakeWorld({
      exec: () => ({ code: HARNESS_EXIT_CODE, stdout: '', stderr: 'broken' }),
    });
    const launcher = launcherFor('codex', world.ports);
    await expect(
      launcher.fix({ batch: 'src/a.ts:1 first\nsrc/b.ts:2 second', repo: '/work/repo', round: 2 }),
    ).rejects.toThrow(`codex exited with code ${String(HARNESS_EXIT_CODE)}`);
    expect(world.execCalls.map((call) => call.args)).toStrictEqual([
      ['exec', '--full-auto', PROMPT],
    ]);
    expect(launcher.promptHash).toBe(PROMPT_HASH);
    expect(createHash('sha256').update(PROMPT_HEAD).digest('hex')).toBe(PROMPT_HASH);
  });
});
