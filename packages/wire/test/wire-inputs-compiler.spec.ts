import { describe, expect, it } from '@rstest/core';
import {
  COMPILE_TIMEOUT_MS,
  REFUSED_NAME,
  REFUSED_SOURCE,
  accepted,
  expectClean,
  expectCleanCall,
  expectRefusedUse,
  expectRetired,
  lineEnding,
  refused,
  refusedAt,
  markedLine,
  stored,
} from './wire-inputs-compiler-support.ts';

describe('wire/wire-inputs compiler', () => {
  it(
    '[wire-inputs:1] a sound map and its exported check types compile clean',
    () => {
      expect(accepted().diagnostics).toStrictEqual([]);
      expect(accepted().unlocated).toStrictEqual([]);
      expect(accepted().status).toBe(0);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:2] a factory that reads a missing dep is refused where the wiring is used',
    () => {
      expectCleanCall('missing');
      expectRefusedUse('missing', 'users');
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:3] a factory that reads a dep of the wrong type is refused',
    () => {
      expectRefusedUse('wrong', 'users');
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:4] the reserved key background is refused',
    () => {
      expectRefusedUse('background', 'background');
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:5] every bad key is named',
    () => {
      expectRefusedUse('two', 'users', 'orders');
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:6] a returned op that needs a dep the map lacks is stored, so the wiring compiles',
    () => {
      expectClean(stored());
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:7] the retired helper names are not exported',
    () => {
      expectRetired('retired-any', 'AnyFactory');
      expectRetired('retired-checked', 'CheckedFactories');
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[wire-inputs:8] only the marked uses are refused, every diagnostic is in the refused file, and the compiler ran',
    () => {
      expect(accepted().status).toBe(0);
      expect(accepted().diagnostics).toStrictEqual([]);
      expect(refused().status).toStrictEqual(expect.any(Number));
      expect(refused().status).not.toBe(0);
      for (const compiled of [accepted(), refused()]) {
        expect(compiled.stderr).toBe('');
        expect(compiled.unlocated).toStrictEqual([]);
      }
      const marked = REFUSED_SOURCE.split('\n').flatMap((text, index) =>
        text.includes('// refuse:') ? [index + 1] : [],
      );
      const stray = refused().diagnostics.filter(
        (found) => found.file !== REFUSED_NAME || !marked.includes(found.line),
      );
      expect(stray).toStrictEqual([]);
    },
    COMPILE_TIMEOUT_MS * 2,
  );

  it(
    '[wire-inputs:9] [regression] an unannotated dependency read is refused on the read',
    () => {
      const found = refusedAt(markedLine(REFUSED_SOURCE, 'unannotated'));
      expect(found.map((diagnostic) => diagnostic.code)).toStrictEqual(['TS2339']);
      expect(found[0]?.message).toBe("Property 'db' does not exist on type 'never'.");
      expect(refusedAt(lineEnding(REFUSED_SOURCE, 'export const untyped = wire({'))).toStrictEqual(
        [],
      );
    },
    COMPILE_TIMEOUT_MS,
  );
});
