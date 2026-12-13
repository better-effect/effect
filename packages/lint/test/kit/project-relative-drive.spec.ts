import { describe, expect, it } from '@rstest/core';
import { projectRelativePath } from '../../src/kit/generated.ts';

type PathRow = readonly [file: string, root: string, expected: string];

const OTHER_DRIVE_CASE_BELOW_ROOT: readonly PathRow[] = [
  ['c:/repo/src/A.ts', 'C:/repo', 'src/A.ts'],
  ['C:/repo/src/A.ts', 'c:/repo', 'src/A.ts'],
  ['c:\\repo\\src\\A.ts', 'C:\\repo', 'src/A.ts'],
  ['C:\\repo\\src\\A.ts', 'c:\\repo\\', 'src/A.ts'],
  ['c:/Mixed/Name.ts', 'C:/', 'Mixed/Name.ts'],
  ['C:\\a.ts', 'c:\\', 'a.ts'],
  ['c:\\elsewhere\\..\\repo\\.\\src\\\\B.ts', 'C:\\repo', 'src/B.ts'],
];

const OTHER_DRIVE_CASE_OUTSIDE_ROOT: readonly PathRow[] = [
  ['d:\\repo\\a.ts', 'C:\\repo', 'd:/repo/a.ts'],
  ['D:/repo/a.ts', 'c:/repo', 'D:/repo/a.ts'],
  ['c:\\Repo\\a.ts', 'C:\\repo', 'c:/Repo/a.ts'],
  ['C:/repo/a.ts', 'c:/Repo', 'C:/repo/a.ts'],
  ['c:\\repo2\\a.ts', 'C:\\repo', 'c:/repo2/a.ts'],
  ['c:\\repo\\..\\other\\a.ts', 'C:\\repo', 'c:/repo/../other/a.ts'],
];

const DRIVE_RELATIVE_ROOT: readonly PathRow[] = [
  ['C:/repo/a.ts', 'C:', 'repo/a.ts'],
  ['c:/a.ts', 'C:', 'c:/a.ts'],
];

const read = (rows: readonly PathRow[]): readonly string[] =>
  rows.map(([file, root]) => projectRelativePath(file, root));

const expected = (rows: readonly PathRow[]): readonly string[] => rows.map((row) => row[2]);

describe('projectRelativePath with drive letters in different case', () => {
  it('[PR-06] a file below the root is relative whatever the case of either drive letter', () => {
    expect(read(OTHER_DRIVE_CASE_BELOW_ROOT)).toStrictEqual(expected(OTHER_DRIVE_CASE_BELOW_ROOT));
  });

  it('[PR-07] [regression] another drive, another directory case and a longer directory name stay absolute', () => {
    expect(read(OTHER_DRIVE_CASE_OUTSIDE_ROOT)).toStrictEqual(
      expected(OTHER_DRIVE_CASE_OUTSIDE_ROOT),
    );
  });

  it('[PR-08] [regression] a drive-relative root reads as before', () => {
    expect(read(DRIVE_RELATIVE_ROOT)).toStrictEqual(expected(DRIVE_RELATIVE_ROOT));
  });
});
