import { describe, expect, it } from '@rstest/core';
import { liftAirlocks, unmarkAirlocks } from '../src/airlock-lift.ts';
import { mergeImports } from '../src/tidy.ts';
import type { ImportExtension } from '../src/types.ts';
import { textOf } from './support/strict-project.ts';

const MARK = 'be-created-x';
const RETHROW = '(cause) => { throw cause; }';
const CORE_IMPORT = `import { airlock } from '@better-effect/core';`;
const HELPER_IMPORT = `import { noRetryAirlock } from '../airlocks/no-retry.ts';`;

const inline = (classify: string, call: string, name = 'airlock'): string =>
  `${name}({ classify: ${classify}, retryOnError: false })(${call})`;
const marked = (classify: string, call: string, name = 'airlock'): string =>
  `${name}({ classify: ${classify}, retryOnError: false, '${MARK}': true })(${call})`;
const moved = (classify: string, call: string, name = 'noRetryAirlock'): string =>
  `${name}(${classify})(${call})`;

function lifted(text: string, style: ImportExtension = '.ts'): string | undefined {
  const result = liftAirlocks({
    file: 'src/a.ts',
    text,
    mark: MARK,
    target: 'airlocks/no-retry.ts',
    style,
  });
  return result === undefined ? undefined : mergeImports(result);
}

function importLineAfter(first: string, style: ImportExtension): string | undefined {
  const text = textOf(first, CORE_IMPORT, `export const a = ${marked(RETHROW, 'load')};`);
  return lifted(text, style)
    ?.split('\n')
    .find((row) => row.includes('noRetryAirlock }'));
}

describe('liftAirlocks', () => {
  it('[ALF-10] an airlock with no mark stays, also with the same text as a marked one', () => {
    const mine = `export const mine = ${inline(RETHROW, 'load')};`;
    const text = textOf(CORE_IMPORT, `export const fresh = ${marked(RETHROW, 'load')};`, mine);
    expect(lifted(text)).toBe(
      textOf(CORE_IMPORT, HELPER_IMPORT, `export const fresh = ${moved(RETHROW, 'load')};`, mine),
    );
    expect(lifted(textOf(CORE_IMPORT, mine))).toBeUndefined();
  });

  it('[ALF-11] a marked airlock inside the call or the classifier of another marked one moves too', () => {
    const inCall = (inner: string): string => `() => go(${inner})`;
    const inClassifier = (inner: string): string => `(cause) => wrap(cause, ${inner})`;
    const text = textOf(
      CORE_IMPORT,
      `export const a = ${marked(RETHROW, inCall(marked('toError', 'load')))};`,
      `export const b = ${marked(inClassifier(marked('toError', 'load')), 'save')};`,
    );
    expect(lifted(text)).toBe(
      textOf(
        HELPER_IMPORT,
        `export const a = ${moved(RETHROW, inCall(moved('toError', 'load')))};`,
        `export const b = ${moved(inClassifier(moved('toError', 'load')), 'save')};`,
      ),
    );
  });

  it('[ALF-12] an airlock that is imported under another name is found', () => {
    const text = textOf(
      `import { airlock as border } from '@better-effect/core';`,
      `export const a = ${marked(RETHROW, 'load', 'border')};`,
    );
    expect(lifted(text)).toBe(textOf(HELPER_IMPORT, `export const a = ${moved(RETHROW, 'load')};`));
  });

  it('[ALF-13] the airlock import goes when nothing uses it and stays when something does', () => {
    const fresh = `export const a = ${marked(RETHROW, 'load')};`;
    const after = `export const a = ${moved(RETHROW, 'load')};`;
    const both = `import { airlock, run } from '@better-effect/core';`;
    const useRun = 'export const b = run;';
    const useAirlock = 'export const c = airlock;';
    expect(lifted(textOf(both, fresh, useRun))).toBe(
      textOf(`import { run } from '@better-effect/core';`, HELPER_IMPORT, after, useRun),
    );
    expect(lifted(textOf(both, fresh, useRun, useAirlock))).toBe(
      textOf(both, HELPER_IMPORT, after, useRun, useAirlock),
    );
  });

  it('[ALF-14] a file that already has the name noRetryAirlock imports the helper as noRetryAirlock2', () => {
    const own = 'export const noRetryAirlock = 1;';
    const text = textOf(CORE_IMPORT, own, `export const a = ${marked(RETHROW, 'load')};`);
    expect(lifted(text)).toBe(
      textOf(
        `import { noRetryAirlock as noRetryAirlock2 } from '../airlocks/no-retry.ts';`,
        own,
        `export const a = ${moved(RETHROW, 'load', 'noRetryAirlock2')};`,
      ),
    );
  });

  it('[ALF-15] the import takes the style of the first relative import, and .ts only when it is allowed', () => {
    const importOf = (extension: ImportExtension): string =>
      `import { noRetryAirlock } from '../airlocks/no-retry${extension}';`;
    expect(importLineAfter(`import { x } from './x.js';`, '.ts')).toBe(importOf('.js'));
    expect(importLineAfter(`import { x } from './x';`, '.ts')).toBe(importOf(''));
    expect(importLineAfter(`import { x } from './x.ts';`, '.ts')).toBe(importOf('.ts'));
    expect(importLineAfter(`import { x } from './x.ts';`, '.js')).toBe(importOf('.js'));
    expect(importLineAfter(`import { x } from 'x';`, '.js')).toBe(importOf('.js'));
    expect(importLineAfter(`import { x } from 'x';`, '')).toBe(importOf(''));
  });

  it('[ALF-16] a classifier that reads a parameter of the outer function keeps its text', () => {
    const classify = '(cause) => new LoadError({ id, cause })';
    const text = textOf(
      CORE_IMPORT,
      `export const load = (id: string) => ${marked(classify, '() => fetch(id)')};`,
    );
    expect(lifted(text)).toBe(
      textOf(
        HELPER_IMPORT,
        `export const load = (id: string) => ${moved(classify, '() => fetch(id)')};`,
      ),
    );
  });
});

describe('unmarkAirlocks', () => {
  it('[ALF-42] the text without its marks is the text of a run that writes no mark', () => {
    const rows = (build: typeof inline): string =>
      textOf(
        CORE_IMPORT,
        `export const a = ${build(RETHROW, `() => go(${build('toError', 'load')})`)};`,
      );
    expect(unmarkAirlocks(rows(marked), MARK)).toBe(rows(inline));
    expect(unmarkAirlocks(rows(inline), MARK)).toBeUndefined();
  });
});
