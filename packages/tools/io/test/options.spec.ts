import { describe, expect, it } from '@rstest/core';
import { takeFlags } from '../src/options.ts';

const FOLDER = '--folder';
const ENTRY = '--entry';
const FLAGS: readonly string[] = [FOLDER, ENTRY];

describe('takeFlags', () => {
  it('[TKF-01] the listed flags are taken with their values, and the other arguments keep their order', () => {
    expect(takeFlags(['a', ENTRY, 'x.md', '--fix', FOLDER, 'docs', 'b'], FLAGS)).toStrictEqual({
      values: new Map([
        [ENTRY, 'x.md'],
        [FOLDER, 'docs'],
      ]),
      rest: ['a', '--fix', 'b'],
    });
  });

  it('[TKF-02] arguments with no listed flag all stay, and no value is taken', () => {
    expect(takeFlags(['--fix', 'a'], FLAGS)).toStrictEqual({
      values: new Map(),
      rest: ['--fix', 'a'],
    });
  });

  it('[TKF-03] a listed flag with no value gives undefined', () => {
    expect(takeFlags([ENTRY, 'x.md', FOLDER], FLAGS)).toBeUndefined();
  });

  it('[TKF-04] a listed flag with an empty value gives undefined', () => {
    expect(takeFlags([FOLDER, ''], FLAGS)).toBeUndefined();
  });

  it('[TKF-05] a listed flag that is given twice gives undefined', () => {
    expect(takeFlags([FOLDER, 'docs', FOLDER, 'docs'], FLAGS)).toBeUndefined();
    expect(takeFlags([FOLDER, 'docs', FOLDER, 'other'], FLAGS)).toBeUndefined();
    expect(takeFlags([ENTRY, 'a', FOLDER, 'docs', ENTRY, 'b'], FLAGS)).toBeUndefined();
  });

  it('[TKF-06] the argument after a listed flag is its value, also when it is a listed flag', () => {
    expect(takeFlags([FOLDER, ENTRY], FLAGS)).toStrictEqual({
      values: new Map([[FOLDER, ENTRY]]),
      rest: [],
    });
  });

  it('[TKF-07] a flag joined to its value with an equals sign stays in the rest', () => {
    expect(takeFlags([`${FOLDER}=docs`], FLAGS)).toStrictEqual({
      values: new Map(),
      rest: [`${FOLDER}=docs`],
    });
  });
});
