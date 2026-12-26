import { describe, expect, it } from '@rstest/core';
import { liftAirlocks } from '../src/airlock-lift.ts';
import { fixUnknownFailure } from '../src/repair-fixes.ts';
import type { FileFix } from '../src/repair-fixes.ts';
import { textOf } from './support/strict-project.ts';

const FILE = 'src/a.ts';
const MARK = 'be-created-x';
const CLASSIFIER = '(cause) => cause';
const REPAIRED = '(cause) => new UnknownFailure({ cause })';
const UNKNOWN_IMPORT = `import { UnknownFailure } from '../airlocks/unknown.ts';`;
const HELPER_IMPORT = `import { noRetryAirlock } from '../airlocks/no-retry.ts';`;
const CALL = `export const a = noRetryAirlock(${CLASSIFIER})(load);`;

function repaired(text: string): FileFix {
  const before = text.slice(0, text.indexOf(CLASSIFIER)).split('\n');
  return fixUnknownFailure(
    text,
    [
      {
        file: FILE,
        line: before.length,
        column: (before.at(-1) ?? '').length + 1,
        code: 2345,
        message: "Type 'unknown' is not assignable to type 'Error'.",
      },
    ],
    { file: FILE, importStyle: 'packages', extension: '.ts' },
  );
}

describe('the UnknownFailure repair of a moved airlock', () => {
  it('[ALF-17] the classifier of an imported noRetryAirlock wraps the raw cause and imports the class', () => {
    const fixed = repaired(textOf(HELPER_IMPORT, CALL));
    expect(fixed).toStrictEqual({
      text: textOf(
        `${HELPER_IMPORT} ${UNKNOWN_IMPORT}`,
        `export const a = noRetryAirlock(${REPAIRED})(load);`,
      ),
      unknownLines: [2],
    });
  });

  it('[ALF-18] [regression] the classifier of an inline airlock gets the same body and import', () => {
    const core = `import { airlock } from '@better-effect/core';`;
    const inline = (classify: string): string =>
      `export const a = airlock({ classify: ${classify}, retryOnError: false })(load);`;
    expect(repaired(textOf(core, inline(CLASSIFIER)))).toStrictEqual({
      text: textOf(`${core} ${UNKNOWN_IMPORT}`, inline(REPAIRED)),
      unknownLines: [2],
    });
  });

  it('[ALF-32] a helper that the codemod imported under a second name is repaired too', () => {
    const text = liftAirlocks({
      file: FILE,
      text: textOf(
        `import { airlock } from '@better-effect/core';`,
        'export const noRetryAirlock = 1;',
        `export const a = airlock({ classify: ${CLASSIFIER}, retryOnError: false, '${MARK}': true })(load);`,
      ),
      mark: MARK,
      target: 'airlocks/no-retry.ts',
      style: '.ts',
    });
    expect(text).toContain(`noRetryAirlock2(${CLASSIFIER})(load)`);
    const fixed = repaired(text ?? '');
    expect(fixed.text).toContain(`noRetryAirlock2(${REPAIRED})(load)`);
    expect(fixed.text).toContain(UNKNOWN_IMPORT);
  });

  it('[ALF-33] [regression] a function that only shares the name of the helper keeps its text', () => {
    const untouched: FileFix = { text: undefined, unknownLines: [] };
    const local = 'const noRetryAirlock = (classify: unknown) => () => classify;';
    const foreign = `import { noRetryAirlock } from './other.ts';`;
    const parameter = `export const a = (noRetryAirlock: Make) => noRetryAirlock(${CLASSIFIER})(load);`;
    const constant = `export const a = () => { const noRetryAirlock = make(); return noRetryAirlock(${CLASSIFIER})(load); };`;
    expect(repaired(textOf(local, CALL))).toStrictEqual(untouched);
    expect(repaired(textOf(foreign, CALL))).toStrictEqual(untouched);
    expect(repaired(textOf(HELPER_IMPORT, parameter))).toStrictEqual(untouched);
    expect(repaired(textOf(HELPER_IMPORT, constant))).toStrictEqual(untouched);
  });
});
