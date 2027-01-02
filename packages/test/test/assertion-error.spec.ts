import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { NamedError, op } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { expectEqual } from '../../kernel/test/support/expect-type.ts';
import { runNode } from '../../kernel/test/support/node-child.ts';
import { assertFailure, assertOk } from '../src/index.ts';
import type { TestAssertionError } from '../src/index.ts';
import { thrownBy } from './support/thrown-by.ts';

class UserAbsent extends NamedError('UserAbsent') {}
class SeatTaken extends NamedError('SeatTaken') {}

type Asserted = Pick<TestAssertionError, 'actual' | 'expected' | 'operator'>;

const ENTRY = path.resolve(import.meta.dirname, '../src/index.ts');
const RSTEST_BIN = path.resolve(
  import.meta.dirname,
  '../../../node_modules/@rstest/core/bin/rstest.js',
);
const RUNNER_TIMEOUT_MS = 60_000;
const RUNNER_CONFIG = `export default {
  globals: true,
  testEnvironment: 'node',
  include: ['*.spec.ts'],
  resolve: { conditionNames: ['@better-effect/source', 'import', 'default'] },
};
`;
const FAILING_SPEC = `import { assertOk } from ${JSON.stringify(ENTRY)};

it('fails', () => {
  assertOk({ kind: 'failure', error: { code: 'E_DIFF' } });
});
`;
const FIX = 'Fix: pass the outcome of await run(op, deps)';

const folders: string[] = [];

function fieldOf(thrown: unknown, key: string): unknown {
  return Reflect.get(Object(thrown), key);
}

function expectAsserted(thrown: unknown, asserted: Asserted): void {
  expect(thrown).toBeInstanceOf(Error);
  expect(fieldOf(thrown, 'name')).toBe('AssertionError');
  expect(fieldOf(thrown, 'actual')).toBe(asserted.actual);
  expect(fieldOf(thrown, 'expected')).toStrictEqual(asserted.expected);
  expect(fieldOf(thrown, 'operator')).toBe(asserted.operator);
}

function callWith(assertion: (...args: never[]) => unknown, args: readonly unknown[]): unknown {
  return Reflect.apply(assertion, undefined, args);
}

function runFailingSpec(): { readonly status: number | null; readonly output: string } {
  const folder = mkdtempSync(path.join(tmpdir(), 'assertion-error-'));
  folders.push(folder);
  const config = path.join(folder, 'rstest.config.mjs');
  writeFileSync(config, RUNNER_CONFIG);
  writeFileSync(path.join(folder, 'failing.spec.ts'), FAILING_SPEC);
  const child = runNode(
    [RSTEST_BIN, 'run', '--root', folder, '--config', config, '--reporter', 'default'],
    { env: { NO_COLOR: '1' }, timeoutMs: RUNNER_TIMEOUT_MS },
  );
  return {
    status: child.status,
    output: stripVTControlCharacters(`${child.stdout}${child.stderr}`),
  };
}

describe('test/assertion-error', () => {
  afterAll(() => {
    for (const folder of folders) rmSync(folder, { recursive: true, force: true });
  });

  it('[TAE-01] assertOk throws the outcome as actual and an ok result as expected', async () => {
    expectEqual<TestAssertionError['operator'], 'assertOk' | 'assertFailure'>();
    const cause = new UserAbsent();
    const outcomes: readonly Result<never, UserAbsent>[] = [
      { kind: 'failure', error: cause },
      { kind: 'defect', defect: cause },
      { kind: 'aborted', reason: cause },
    ];
    for (const outcome of outcomes) {
      const thrown = await thrownBy(() => assertOk(outcome));
      expectAsserted(thrown, { actual: outcome, expected: { kind: 'ok' }, operator: 'assertOk' });
      expect(fieldOf(thrown, 'cause')).toBe(cause);
    }
  });

  it('[TAE-02] assertFailure throws the outcome as actual and the named failure as expected', async () => {
    const cause = new UserAbsent();
    const outcomes: readonly Result<number, UserAbsent | SeatTaken | string>[] = [
      { kind: 'ok', value: 1 },
      { kind: 'defect', defect: cause },
      { kind: 'aborted', reason: cause },
      { kind: 'failure', error: new SeatTaken() },
      { kind: 'failure', error: 'plain' },
    ];
    for (const outcome of outcomes) {
      const thrown = await thrownBy(() => assertFailure(outcome, 'UserAbsent'));
      expectAsserted(thrown, {
        actual: outcome,
        expected: { kind: 'failure', error: { name: 'UserAbsent' } },
        operator: 'assertFailure',
      });
    }
  });

  it(
    '[TAE-03] rstest prints the difference between expected and actual',
    () => {
      const { status, output } = runFailingSpec();
      expect(status).toBe(1);
      expect(output).toMatch(/^\s*-\s+"kind": "ok",?$/mu);
      expect(output).toMatch(/^\s*\+\s+"kind": "failure",?$/mu);
      expect(output).toContain('"code": "E_DIFF"');
    },
    RUNNER_TIMEOUT_MS,
  );

  it('[TAE-04] a runner can replace actual and expected with text', async () => {
    const thrown = await thrownBy(() => assertOk({ kind: 'defect', defect: 'broken' }));
    expect(fieldOf(thrown, 'operator')).toBe('assertOk');
    for (const key of ['actual', 'expected']) {
      expect(Reflect.set(Object(thrown), key, `${key} as text`)).toBe(true);
      expect(fieldOf(thrown, key)).toBe(`${key} as text`);
    }
  });

  it('[TAE-05] a value that is no result is refused with the fix', async () => {
    const cases: readonly (readonly [value: unknown, message: string])[] = [
      [Promise.resolve(1), 'expected a result but got a promise. Fix: await the promise first'],
      [op('idle')(async () => Promise.resolve(1)), `expected a result but got a function. ${FIX}`],
      [{ kind: 'other' }, `expected a result but got {"kind":"other"}. ${FIX}`],
      [null, `expected a result but got null. ${FIX}`],
      [undefined, `expected a result but got undefined. ${FIX}`],
    ];
    for (const [value, message] of cases) {
      const fromOk = await thrownBy(() => callWith(assertOk, [value]));
      expectAsserted(fromOk, { actual: value, expected: { kind: 'ok' }, operator: 'assertOk' });
      expect(fieldOf(fromOk, 'message')).toBe(message);
      expect(fieldOf(fromOk, 'cause')).toBeUndefined();
      const fromFailure = await thrownBy(() => callWith(assertFailure, [value, 'UserAbsent']));
      expectAsserted(fromFailure, {
        actual: value,
        expected: { kind: 'failure', error: { name: 'UserAbsent' } },
        operator: 'assertFailure',
      });
      expect(fieldOf(fromFailure, 'message')).toBe(message);
      expect(fieldOf(fromFailure, 'cause')).toBeUndefined();
    }
  });
});
