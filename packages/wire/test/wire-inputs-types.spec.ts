import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/core';
import { wire } from '../src/index.ts';
import type { FactoryContext } from '../src/index.ts';
import { assertFailure } from '../../kernel/test/support/outcomes.ts';
import {
  COMPILE_TIMEOUT_MS,
  badKeys,
  errors,
  expectClean,
  expectCleanCall,
  expectRefusedUse,
  indexed,
  inferred,
  mixed,
  unionOp,
  unions,
} from './wire-inputs-compiler-support.ts';

describe('wire/wire-inputs types', () => {
  it(
    '[wire-inputs:11] a union of factory maps with a missing dep is refused where the wiring is used',
    () => {
      expectCleanCall('union-map');
      expectRefusedUse('union-map', 'users');
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:12] a union of factory maps with the reserved key is refused where the wiring is used',
    () => {
      expectCleanCall('union-background');
      expectRefusedUse('union-background', 'background');
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:13] a factory typed as a union is refused when one of its signatures reads a missing dep',
    () => {
      expectCleanCall('union-factory');
      expectRefusedUse('union-factory', 'users');
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:14] a factory that may return an op is stored whatever it returns, so the wiring compiles',
    () => {
      expectClean(unionOp());
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:15] [regression] unions that every branch satisfies compile clean',
    () => {
      expectClean(unions());
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:16] an inferred union of sound maps compiles clean',
    () => {
      expectClean(inferred());
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:17] an inferred union of maps names only the key with a missing dep',
    () => {
      expectCleanCall('inferred-missing');
      expectRefusedUse('inferred-missing', 'users');
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:18] the reserved key background is refused behind a string index signature',
    () => {
      expectCleanCall('indexed-background');
      expectRefusedUse('indexed-background', 'background');
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:19] [regression] bare, sound, and op-returning string-indexed maps compile clean',
    () => {
      expectClean(indexed());
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:22] string-indexed maps name the unsatisfied factory in either intersection order',
    () => {
      expectCleanCall('indexed-missing');
      expectRefusedUse('indexed-missing', 'users');
      expectCleanCall('indexed-missing-first');
      expectRefusedUse('indexed-missing-first', 'users');
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:23] a string-indexed map names the factory whose dependency has the wrong type',
    () => {
      expectCleanCall('indexed-wrong');
      expectRefusedUse('indexed-wrong', 'users');
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:24] BadInputs names the unsatisfied factory beside a string index signature',
    () => {
      expectClean(badKeys());
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:20] the wiring of a union of maps keeps the typed failure of a key that only one map holds',
    async () => {
      expectClean(errors());
      const failing = op<{ errors: 'unavailable' }>('remote')((ctx) => ctx.fail('unavailable'));
      const wiring = wire({
        remote: async (_deps: object, { use }: FactoryContext<'unavailable'>) => use(failing),
      });
      expect(assertFailure(await run(wiring))).toBe('unavailable');
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:21] [regression] a record typed FactoryRecord and a map hold factories whose contexts declare different errors',
    () => {
      expectClean(mixed());
    },
    COMPILE_TIMEOUT_MS,
  );
});
