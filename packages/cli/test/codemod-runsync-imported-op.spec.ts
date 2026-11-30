/*
# Feature: the full codemod runs `Effect.runSync(importedOp(...))` as an async run (T-1410, router upgrade run 7, test/endpoint.test.ts:83-85)

Background
  Given a project with `src/key.ts` exporting `requireKey = Effect.fn('requireKey')(function* (value) { ... yield* new Refused(...) ... })` and `test/key.test.ts` importing it and calling `Effect.runSync(requireKey(...))` in a synchronous `it` callback (twice inside `expect(() => ...).toThrow(...)`, once as an `expect(...)` subject)

Scenario: the migrated project type-checks and the test passes
  When the real codemod migrates both files (several passes, the hint is read again before each pass), tsc checks the result and node runs the test callbacks
  Then tsc reports nothing, no `effect` import is left, no `Effect.runSync` is left and the three assertions hold (the refusal rejects with its message, the valid key resolves)

Scenario: a second run changes nothing (idempotent)
  Given the files the first run wrote
  When the codemod runs again
  Then every file has the same text

Scenario: a call in a function that cannot become async stays a typed fallback (exceptional)
  Given a getter or a sync exported function that calls `Effect.runSync(requireKey(k))`
  When the codemod runs
  Then that site is reported as a residual `fallbackRunSync` and its text is unchanged

Scenario: a callee that is a plain function after migration is not run (exceptional)
  Given an exported `Effect.fn` that the same file also runs with `Effect.runSync` (migrate-gen then makes it a plain function) and an importer that calls `Effect.runSync(stamp(...))` of it
  Then the hint never lists it (it is not `op(...)` in any pass) and the importer site stays as written

Unit tests are generated from this BDD description.
*/
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import {
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const exec = promisify(execFile);
const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');

const KEY = `import { Data, Effect } from 'effect';
export class Refused extends Data.TaggedError('Refused')<{ readonly message: string }> {}
export const requireKey = Effect.fn('requireKey')(function* (value: string | undefined) {
  const key = (value ?? '').trim();
  if (!/^sk_test_/.test(key)) {
    return yield* new Refused({ message: 'Refusing to run: the key must be a test-mode key.' });
  }
  return key;
});
`;

/** A stand-in for the test runner so the migrated callbacks run under plain node. */
const HARNESS = `export const tests: Array<{ readonly name: string; readonly fn: () => unknown }> = [];
export const it = (name: string, fn: () => unknown): void => {
  tests.push({ name, fn });
};
const fail = (message: string): never => {
  throw new Error(message);
};
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));
export const expect = (actual: unknown) => ({
  toBe: (expected: unknown): void => {
    if (actual !== expected) fail(\`expected \${String(expected)}, got \${String(actual)}\`);
  },
  toThrow: (pattern: RegExp): void => {
    if (typeof actual !== 'function') return fail('toThrow needs a function');
    try {
      actual();
    } catch (error) {
      if (pattern.test(messageOf(error))) return;
      return fail(\`wrong message: \${messageOf(error)}\`);
    }
    return fail('did not throw');
  },
  rejects: {
    toThrow: async (pattern: RegExp): Promise<void> => {
      try {
        await actual;
      } catch (error) {
        if (pattern.test(messageOf(error))) return;
        return fail(\`wrong message: \${messageOf(error)}\`);
      }
      return fail('did not reject');
    },
  },
});
`;

const KEY_TEST = `import { Effect } from 'effect';
import { expect, it } from './harness.ts';
import { requireKey } from './key.ts';

it('refuses live-mode and publishable keys', () => {
  expect(() => Effect.runSync(requireKey('sk_live_123'))).toThrow(/test-mode key/);
  expect(() => Effect.runSync(requireKey('pk_test_123'))).toThrow(/test-mode key/);
  expect(Effect.runSync(requireKey(' sk_test_abc '))).toBe('sk_test_abc');
});
`;

const CHECK = `import { tests } from './harness.ts';
import './key.test.ts';
const done: string[] = [];
for (const test of tests) {
  await test.fn();
  done.push(test.name);
}
console.log(JSON.stringify(done));
`;

const FILES = ['src/key.ts', 'src/key.test.ts', 'src/harness.ts'];

async function migrate(): Promise<{
  readonly dir: string;
  readonly first: Readonly<Record<string, string>>;
  readonly second: Readonly<Record<string, string>>;
}> {
  const dir = await makeProject({
    'src/key.ts': KEY,
    'src/key.test.ts': KEY_TEST,
    'src/harness.ts': HARNESS,
    'package.json': JSON.stringify({ type: 'module' }),
  });
  await linkWorkspace(dir, ['core', 'wire']);
  const plugin = await loadRealPlugin();
  const options = { cwd: dir, files: FILES, plugin };
  const read = async (): Promise<Record<string, string>> =>
    Object.fromEntries(
      await Promise.all(FILES.map(async (file) => [file, await readFileText(dir, file)] as const)),
    );
  expect((await runCodemod(options, realPorts)).errors).toEqual([]);
  const first = await read();
  expect((await runCodemod(options, realPorts)).errors).toEqual([]);
  return { dir, first, second: await read() };
}

describe('codemod over a test that runs an imported op synchronously', () => {
  it('[T-1410] the migrated project type-checks and the callbacks pass', async () => {
    const { dir, first } = await migrate();
    expect(first['src/key.test.ts']).not.toContain('Effect');
    const checked = await realPorts.exec.run(
      process.execPath,
      [tscPath, '--noEmit', '-p', 'tsconfig.json'],
      dir,
    );
    expect(checked.stdout + checked.stderr).toBe('');
    expect(checked.code).toBe(0);
    await writeFile(join(dir, 'src/check.ts'), CHECK);
    const { stdout } = await exec(
      process.execPath,
      ['--conditions=@better-effect/source', 'src/check.ts'],
      { cwd: dir },
    );
    expect(JSON.parse(stdout)).toEqual(['refuses live-mode and publishable keys']);
  }, 90_000);

  it('[T-1410] a second run changes nothing', async () => {
    const { first, second } = await migrate();
    expect(second).toEqual(first);
  }, 90_000);

  it('[T-1410] a call in a function that cannot become async stays a typed fallback (exceptional)', async () => {
    const legacy = `import { Effect } from 'effect';
import { requireKey } from './key.ts';
export function legacy(value: string): string {
  return Effect.runSync(requireKey(value));
}
`;
    const dir = await makeProject({
      'src/key.ts': KEY,
      'src/legacy.ts': legacy,
      'package.json': JSON.stringify({ type: 'module' }),
    });
    await linkWorkspace(dir, ['core', 'wire']);
    const result = await runCodemod(
      { cwd: dir, files: ['src/key.ts', 'src/legacy.ts'], plugin: await loadRealPlugin() },
      realPorts,
    );
    expect(result.errors).toEqual([]);
    expect(await readFileText(dir, 'src/legacy.ts')).toBe(legacy);
    expect(
      result.residual.filter((site) => site.file === 'src/legacy.ts').map((site) => site.messageId),
    ).toEqual(['fallbackRunSync']);
  }, 90_000);

  it('[T-1410] a callee that migrate-gen makes a plain function is not run (exceptional)', async () => {
    const plain = `import { Effect } from 'effect';
export const stamp = Effect.fn('stamp')(function* (value: string) {
  return yield* Effect.succeed(value.trim());
});
export const stampedHere = (): string => Effect.runSync(stamp(' b '));
`;
    const caller = `import { Effect } from 'effect';
import { expect, it } from './harness.ts';
import { stamp } from './plain.ts';
it('stamps', () => {
  expect(Effect.runSync(stamp(' a '))).toBe('a');
});
`;
    const dir = await makeProject({
      'src/plain.ts': plain,
      'src/plain.test.ts': caller,
      'src/harness.ts': HARNESS,
      'package.json': JSON.stringify({ type: 'module' }),
    });
    await linkWorkspace(dir, ['core', 'wire']);
    const result = await runCodemod(
      {
        cwd: dir,
        files: ['src/plain.ts', 'src/plain.test.ts', 'src/harness.ts'],
        plugin: await loadRealPlugin(),
      },
      realPorts,
    );
    expect(result.errors).toEqual([]);
    expect(await readFileText(dir, 'src/plain.ts')).not.toContain('op(');
    expect(await readFileText(dir, 'src/plain.test.ts')).toContain('Effect.runSync(stamp(');
  }, 90_000);
});
