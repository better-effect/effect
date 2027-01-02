import { afterEach, describe, expect, it } from '@rstest/core';
import {
  commit,
  makeRepo,
  expectEnding,
  removeTempDirs,
} from '@better-effect/tools-test-support/pr-frozen';
import {
  ALLOW_FILE,
  headOf,
  headerLine,
  listedFiles,
  passedLine,
  runRedScope,
} from './support/red-scope.ts';

const ONE_LINE = 'one\n';

const TWO_LINES = 'one\ntwo\n';

const THREE_LINES = 'one\ntwo\nthree\n';

const LIST_FILE = 'tools/tsconfig.spec.json';

const PLAIN_LIST_FILE = 'tools/list.txt';

function listText(entries: readonly string[]): string {
  const lines = entries.map((entry, index) => {
    const comma = index === entries.length - 1 ? '' : ',';
    return `    "${entry}"${comma}`;
  });
  return `{\n  "include": [\n${lines.join('\n')}\n  ]\n}\n`;
}

afterEach(removeTempDirs);

describe('check-red-scope on one-line additions (DL-288)', () => {
  it('[RL-01] a one-line addition to an existing JSON list is not listed (valid)', () => {
    const repo = makeRepo({ base: { [ALLOW_FILE]: ONE_LINE }, red: { [ALLOW_FILE]: TWO_LINES } });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 0, passedLine(repo.redSha));
    expect(listedFiles(result)).toEqual([]);
  });

  it('[RL-02] a two-line addition to an existing file outside the scope is listed (invalid)', () => {
    const repo = makeRepo({ base: { [ALLOW_FILE]: ONE_LINE }, red: { [ALLOW_FILE]: THREE_LINES } });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 1, headerLine(repo.redSha));
    expect(listedFiles(result)).toEqual([ALLOW_FILE]);
  });

  it('[RL-03] a one-line edit that also deletes one line is listed (invalid)', () => {
    const repo = makeRepo({
      base: { [ALLOW_FILE]: TWO_LINES },
      red: { [ALLOW_FILE]: 'one\nchanged\n' },
    });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 1, headerLine(repo.redSha));
    expect(listedFiles(result)).toEqual([ALLOW_FILE]);
  });

  it('[RL-04] a new file of one line outside the scope is listed (invalid)', () => {
    const repo = makeRepo({ red: { [ALLOW_FILE]: ONE_LINE } });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 1, headerLine(repo.redSha));
    expect(listedFiles(result)).toEqual([ALLOW_FILE]);
  });

  it('[RL-05] a binary file outside the scope is listed (exceptional)', () => {
    const binary = 'assets/logo.bin';
    const repo = makeRepo({ base: { [binary]: 'a\0b\n' }, red: { [binary]: 'a\0c\n' } });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 1, headerLine(repo.redSha));
    expect(listedFiles(result)).toEqual([binary]);
  });

  it('[RL-06] two RED commits that add one line each to the same file are listed together as two lines (exceptional)', () => {
    const repo = makeRepo({ base: { [ALLOW_FILE]: ONE_LINE }, red: { [ALLOW_FILE]: TWO_LINES } });
    commit(repo.cwd, 'second red', { [ALLOW_FILE]: THREE_LINES });
    const sha = headOf(repo);
    const result = runRedScope(repo, [sha]);
    expectEnding(result, 1, headerLine(sha));
    expect(listedFiles(result)).toEqual([ALLOW_FILE]);
  });

  it('[RL-07] a one-line addition passes beside a hand-edited file, and only the hand-edited file is listed (valid, invalid)', () => {
    const repo = makeRepo({
      base: { [ALLOW_FILE]: ONE_LINE },
      red: { [ALLOW_FILE]: TWO_LINES, 'package.json': '{}\n' },
    });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 1, headerLine(repo.redSha));
    expect(listedFiles(result)).toEqual(['package.json']);
  });
});

describe('check-red-scope on a list entry appended to a JSON file (DL-288)', () => {
  it('[RL-08] one entry appended at the end of a JSON list, where the line before gains only a comma, is not listed (valid)', () => {
    const repo = makeRepo({
      base: { [LIST_FILE]: listText(['a']) },
      red: { [LIST_FILE]: listText(['a', 'b']) },
    });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 0, passedLine(repo.redSha));
    expect(listedFiles(result)).toEqual([]);
  });

  it('[RL-09] [regression] an append where the line before changes in more than the comma is listed (invalid)', () => {
    const repo = makeRepo({
      base: { [LIST_FILE]: listText(['a']) },
      red: { [LIST_FILE]: listText(['changed', 'b']) },
    });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 1, headerLine(repo.redSha));
    expect(listedFiles(result)).toEqual([LIST_FILE]);
  });

  it('[RL-10] [regression] an append of two entries is listed (invalid)', () => {
    const repo = makeRepo({
      base: { [LIST_FILE]: listText(['a']) },
      red: { [LIST_FILE]: listText(['a', 'b', 'c']) },
    });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 1, headerLine(repo.redSha));
    expect(listedFiles(result)).toEqual([LIST_FILE]);
  });

  it('[RL-11] [regression] the same append in a file that is not JSON is listed (invalid)', () => {
    const repo = makeRepo({
      base: { [PLAIN_LIST_FILE]: listText(['a']) },
      red: { [PLAIN_LIST_FILE]: listText(['a', 'b']) },
    });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 1, headerLine(repo.redSha));
    expect(listedFiles(result)).toEqual([PLAIN_LIST_FILE]);
  });

  it('[RL-12] [regression] an object property appended in a JSON file, where the line before gains only a comma, is listed (invalid)', () => {
    const repo = makeRepo({
      base: { [LIST_FILE]: '{\n  "name": "x"\n}\n' },
      red: { [LIST_FILE]: '{\n  "name": "x",\n  "version": "0.1.0"\n}\n' },
    });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 1, headerLine(repo.redSha));
    expect(listedFiles(result)).toEqual([LIST_FILE]);
  });

  it('[RL-2686-1] [regression] @DL-288 an item appended to an inner JSON array is not listed (valid)', () => {
    const repo = makeRepo({
      base: { [LIST_FILE]: '[\n  [\n    "a"\n  ]\n]\n' },
      red: { [LIST_FILE]: '[\n  [\n    "a",\n    "b"\n  ]\n]\n' },
    });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 0, passedLine(repo.redSha));
    expect(listedFiles(result)).toEqual([]);
  });

  it('[RL-2686-2] [regression] @DL-288 an item appended to a deeply nested JSON list beside a stable sibling is not listed (valid)', () => {
    const repo = makeRepo({
      base: {
        [LIST_FILE]:
          '{\n  "groups": [\n    {},\n    {\n      "include": [\n        "a"\n      ]\n    }\n  ]\n}\n',
      },
      red: {
        [LIST_FILE]:
          '{\n  "groups": [\n    {},\n    {\n      "include": [\n        "a",\n        "b"\n      ]\n    }\n  ]\n}\n',
      },
    });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 0, passedLine(repo.redSha));
    expect(listedFiles(result)).toEqual([]);
  });

  it('[RL-2686-3] [regression] @DL-288 an appended JSON list item with a trailing comment is listed (invalid)', () => {
    const repo = makeRepo({
      base: { [LIST_FILE]: listText(['a']) },
      red: { [LIST_FILE]: '{\n  "include": [\n    "a",\n    "b" // comment\n  ]\n}\n' },
    });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 1, headerLine(repo.redSha));
    expect(listedFiles(result)).toEqual([LIST_FILE]);
  });
});
