import { rmSync } from 'node:fs';
import { afterEach, describe, expect, it } from '@rstest/core';
import { tempDirs, commit, makeRepo, expectEnding } from './support/pr-frozen.ts';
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

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('check-red-scope on one-line additions (DL-288)', () => {
  it('[RL-01] a one-line addition to an existing clean-room-allow.json is not listed (valid)', () => {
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
