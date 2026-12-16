import { rmSync } from 'node:fs';
import { afterEach, describe, expect, it } from '@rstest/core';
import {
  SOURCE,
  BASE_SPEC,
  RED_SPEC,
  SECOND_RED_SPEC,
  MERGE_SPEC,
  MOVED_BASE_SPEC,
  MOVED_RED_SPEC,
  BASE_TEXT,
  EDITED_TEXT,
  OWN_COPY,
  MAIN_MOVED_SPEC,
  PLAIN_BODY,
  NOT_NEEDED_NOTICE,
  NEEDS_BASELINE,
  tempDirs,
  git,
  commit,
  makeRepo,
  remove,
  mergeMain,
  stageMove,
  move,
  mergeMainWith,
  runGate,
  ready,
  baseline,
  changedSince,
  unchangedSince,
  refusedBaseline,
  linesOf,
  expectEnding,
} from './support/pr-frozen.ts';
import type { ProcessResult } from './support/pr-frozen.ts';

const ACCENT_FIXTURE = 'pkg/fixtures/é.json';

const ACCENT_SPEC = 'pkg/é.spec.ts';

const ACCENT_BASE_SPEC = 'other/test/ü.spec.ts';

const SOURCE_INTO_TEST = 'pkg/test/a.ts';

const SPEC_INTO_SOURCE = 'src/moved.ts';

const RED_TEXT = 'red a\n';

const SHARED_TEXT = 'shared\n';

const FIRST_COPY = 'pkg/test/one.spec.ts';

const SECOND_COPY = 'pkg/test/two.spec.ts';

const FIRST_FROZEN = 'pkg/test/first.ts';

const FIRST_FROZEN_MOVED = 'pkg/test/moved/second.ts';

const SECOND_SOURCE = 'src/second.ts';

const SECOND_SOURCE_MOVED = 'src/first.ts';

const ACCENT_SPACED_SPEC = 'pkg/é a.spec.ts';

const MOVED_ACCENT_SPEC = 'pkg/test/é a.spec.ts';

const UNKNOWN_SHA = 'f'.repeat(40);

const CONFLICTING_LINES = /\b(?:two|different|conflicting|multiple|more than one)\b/iu;

const SAID_MISSING = /\b(?:missing|not set|unset|required)\b/iu;

function listedAfter(result: ProcessResult, heading: string): readonly string[] {
  const lines = linesOf(result.stdout).filter((line) => line !== '');
  return lines.slice(lines.findIndex((line) => line.startsWith(heading)) + 1);
}

function expectDiagnosis(result: ProcessResult, subject: string, wrong: RegExp): void {
  const naming = linesOf(result.output).filter((line) => line.includes(subject));
  expect(naming.some((line) => wrong.test(line))).toBe(true);
  expect(result.status).toBe(2);
}

function expectStoredName(result: ProcessResult, stored: string): void {
  expect(linesOf(result.stdout)).toContain(stored);
  expect(result.stdout).not.toContain('\\303');
  expect(result.stdout).not.toContain('"');
  expect(result.status).toBe(1);
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('check-pr-frozen paths and baselines', () => {
  it('[PF-08] a baseline outside the history of the head fails (invalid)', () => {
    const repo = makeRepo();
    git(repo.cwd, ['checkout', '-q', '-b', 'unrelated', repo.baseSha]);
    const unrelated = commit(repo.cwd, 'unrelated', { [SOURCE]: 'export const a = 3;\n' });
    git(repo.cwd, ['checkout', '-q', 'issue-1']);
    const result = runGate(repo.cwd, ready(baseline(unrelated.toUpperCase()), repo.baseSha));
    expectEnding(result, 1, `RED-SHA ${unrelated} is not in the history of the pull request head`);
  });

  it('[PF-09] a baseline the repository does not know is an error (exceptional)', () => {
    const repo = makeRepo();
    const result = runGate(repo.cwd, ready(baseline(UNKNOWN_SHA), repo.baseSha));
    expectEnding(result, 2, `unknown commit ${UNKNOWN_SHA}`);
  });

  it('[PF-10] two different baseline lines are an error (exceptional)', () => {
    const repo = makeRepo();
    const body = `${baseline(repo.redSha)}RED-SHA: ${repo.baseSha}\n`;
    expectDiagnosis(runGate(repo.cwd, ready(body, repo.baseSha)), 'RED-SHA', CONFLICTING_LINES);
  });

  it('[PF-11] a missing base sha is an error (exceptional)', () => {
    const repo = makeRepo();
    const result = runGate(repo.cwd, { PR_BODY: baseline(repo.redSha), PR_DRAFT: 'false' });
    expectDiagnosis(result, 'BASE_SHA', SAID_MISSING);
  });

  it('[PF-16] paths with non-ASCII names are read, matched and reported as stored (valid, invalid)', () => {
    const unlocked = makeRepo({ red: { [ACCENT_FIXTURE]: '{}\n' } });
    expectStoredName(runGate(unlocked.cwd, ready(PLAIN_BODY, unlocked.baseSha)), ACCENT_FIXTURE);

    const edited = makeRepo({ red: { [ACCENT_SPEC]: 'red\n' } });
    commit(edited.cwd, 'green', { [ACCENT_SPEC]: 'weakened\n' });
    const changed = runGate(edited.cwd, ready(baseline(edited.redSha), edited.baseSha));
    expectStoredName(changed, ACCENT_SPEC);

    const merged = makeRepo({ base: { [ACCENT_BASE_SPEC]: 'base\n' } });
    const tip = mergeMain(merged, { [ACCENT_BASE_SPEC]: 'main\n' });
    const inherited = runGate(merged.cwd, ready(baseline(merged.redSha), tip));
    expectEnding(inherited, 0, unchangedSince(merged.redSha));
  });

  it('[PF-17] a baseline from the history of the base branch fails (invalid)', () => {
    const repo = makeRepo();
    const result = runGate(repo.cwd, ready(baseline(repo.baseSha), repo.baseSha));
    expectEnding(result, 1, refusedBaseline(repo.baseSha));
  });

  it('[PF-27] a ready pull request whose only frozen change is a move with the same bytes needs no baseline (valid)', () => {
    const repo = makeRepo();
    git(repo.cwd, ['checkout', '-q', '-b', 'move-only', repo.baseSha]);
    move(repo.cwd, 'move a spec', [[BASE_SPEC, MOVED_BASE_SPEC]]);
    expectEnding(runGate(repo.cwd, ready(PLAIN_BODY, repo.baseSha)), 0, NOT_NEEDED_NOTICE);
  });

  it('[PF-27] [regression] a moved spec with one changed line still needs a baseline (invalid)', () => {
    const repo = makeRepo();
    git(repo.cwd, ['checkout', '-q', '-b', 'move-only', repo.baseSha]);
    stageMove(repo.cwd, BASE_SPEC, MOVED_BASE_SPEC);
    commit(repo.cwd, 'move and edit a spec', { [MOVED_BASE_SPEC]: EDITED_TEXT });
    const result = runGate(repo.cwd, ready(PLAIN_BODY, repo.baseSha));
    expectEnding(result, 1, NEEDS_BASELINE);
    expect(listedAfter(result, NEEDS_BASELINE)).toStrictEqual([BASE_SPEC, MOVED_BASE_SPEC]);
  });

  it('[PF-28] a RED spec moved with the same bytes after the RED commit counts as unchanged (valid)', () => {
    const repo = makeRepo();
    move(repo.cwd, 'move the RED spec', [[RED_SPEC, MOVED_RED_SPEC]]);
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), repo.baseSha));
    expectEnding(result, 0, unchangedSince(repo.redSha));
  });

  it('[PF-28] [regression] a moved RED spec with one changed line reports both paths (invalid)', () => {
    const repo = makeRepo();
    stageMove(repo.cwd, RED_SPEC, MOVED_RED_SPEC);
    commit(repo.cwd, 'move and edit the RED spec', { [MOVED_RED_SPEC]: EDITED_TEXT });
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), repo.baseSha));
    expectEnding(result, 1, changedSince(repo.redSha));
    expect(listedAfter(result, changedSince(repo.redSha))).toStrictEqual([
      RED_SPEC,
      MOVED_RED_SPEC,
    ]);
  });

  it('[PF-29] [regression] a move across the frozen boundary or with a mode change is reported (invalid)', () => {
    const inward = makeRepo();
    move(inward.cwd, 'move a source file into a test folder', [[SOURCE, SOURCE_INTO_TEST]]);
    const intoTest = runGate(inward.cwd, ready(baseline(inward.redSha), inward.baseSha));
    expectEnding(intoTest, 1, changedSince(inward.redSha));
    expect(listedAfter(intoTest, changedSince(inward.redSha))).toStrictEqual([SOURCE_INTO_TEST]);

    const outward = makeRepo();
    move(outward.cwd, 'move the RED spec into the source folder', [[RED_SPEC, SPEC_INTO_SOURCE]]);
    const outOfTest = runGate(outward.cwd, ready(baseline(outward.redSha), outward.baseSha));
    expectEnding(outOfTest, 1, changedSince(outward.redSha));
    expect(listedAfter(outOfTest, changedSince(outward.redSha))).toStrictEqual([RED_SPEC]);

    const executable = makeRepo();
    stageMove(executable.cwd, RED_SPEC, MOVED_RED_SPEC);
    git(executable.cwd, ['update-index', '--chmod=+x', '--', MOVED_RED_SPEC]);
    commit(executable.cwd, 'move and chmod the RED spec');
    expect(git(executable.cwd, ['ls-tree', 'HEAD', '--', MOVED_RED_SPEC])).toContain('100755 blob');
    const result = runGate(executable.cwd, ready(baseline(executable.redSha), executable.baseSha));
    expectEnding(result, 1, changedSince(executable.redSha));
    expect(listedAfter(result, changedSince(executable.redSha))).toStrictEqual([
      RED_SPEC,
      MOVED_RED_SPEC,
    ]);
  });

  it('[PF-30] identical frozen files pair one to one and an unrelated move of the same bytes does not split a move (valid, invalid)', () => {
    const twins = makeRepo({ red: { [RED_SPEC]: SHARED_TEXT, [SECOND_RED_SPEC]: SHARED_TEXT } });
    move(twins.cwd, 'move both RED specs', [
      [RED_SPEC, MOVED_RED_SPEC],
      [SECOND_RED_SPEC, FIRST_COPY],
    ]);
    const moved = runGate(twins.cwd, ready(baseline(twins.redSha), twins.baseSha));
    expectEnding(moved, 0, unchangedSince(twins.redSha));

    const copied = makeRepo();
    git(copied.cwd, ['rm', '-q', '--', RED_SPEC]);
    commit(copied.cwd, 'one RED spec becomes two copies', {
      [FIRST_COPY]: RED_TEXT,
      [SECOND_COPY]: RED_TEXT,
    });
    const extra = runGate(copied.cwd, ready(baseline(copied.redSha), copied.baseSha));
    expectEnding(extra, 1, changedSince(copied.redSha));
    const listed = listedAfter(extra, changedSince(copied.redSha));
    expect(listed).toHaveLength(1);
    expect([FIRST_COPY, SECOND_COPY]).toContain(listed[0]);

    const crossed = makeRepo({
      red: { [FIRST_FROZEN]: SHARED_TEXT, [SECOND_SOURCE]: SHARED_TEXT },
    });
    move(crossed.cwd, 'two moves of the same bytes', [
      [FIRST_FROZEN, FIRST_FROZEN_MOVED],
      [SECOND_SOURCE, SECOND_SOURCE_MOVED],
    ]);
    const split = runGate(crossed.cwd, ready(baseline(crossed.redSha), crossed.baseSha));
    expectEnding(split, 0, unchangedSince(crossed.redSha));
  });

  it('[PF-31] a spec with a non-ASCII name and a space moved with the same bytes counts as unchanged (valid)', () => {
    const repo = makeRepo({ red: { [ACCENT_SPACED_SPEC]: RED_TEXT } });
    move(repo.cwd, 'move the accented spec', [[ACCENT_SPACED_SPEC, MOVED_ACCENT_SPEC]]);
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), repo.baseSha));
    expectEnding(result, 0, unchangedSince(repo.redSha));
  });

  it('[PF-31] [regression] an edited moved non-ASCII spec is reported as stored (invalid)', () => {
    const repo = makeRepo({ red: { [ACCENT_SPACED_SPEC]: RED_TEXT } });
    move(repo.cwd, 'move the accented spec', [[ACCENT_SPACED_SPEC, MOVED_ACCENT_SPEC]]);
    commit(repo.cwd, 'edit the moved accented spec', { [MOVED_ACCENT_SPEC]: EDITED_TEXT });
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), repo.baseSha));
    expectStoredName(result, MOVED_ACCENT_SPEC);
  });

  it('[PF-32] [regression] a base sha the repository does not know is an error (exceptional)', () => {
    const repo = makeRepo();
    const result = runGate(repo.cwd, ready(PLAIN_BODY, UNKNOWN_SHA));
    expectEnding(result, 2, UNKNOWN_SHA);
  });

  it('[PF-33] [regression] a frozen file that main deleted, added or moved never pairs with an own change (valid, invalid)', () => {
    const deleted = makeRepo();
    const deletedTip = mergeMainWith(deleted, () =>
      remove(deleted.cwd, 'main deletes a spec', [BASE_SPEC]),
    );
    commit(deleted.cwd, 'own copy of the spec main deleted', { [OWN_COPY]: BASE_TEXT });
    const ownAddition = runGate(deleted.cwd, ready(baseline(deleted.redSha), deletedTip));
    expectEnding(ownAddition, 1, changedSince(deleted.redSha));
    expect(listedAfter(ownAddition, changedSince(deleted.redSha))).toStrictEqual([OWN_COPY]);

    const added = makeRepo();
    const addedTip = mergeMain(added, { [MERGE_SPEC]: RED_TEXT });
    remove(added.cwd, 'own RED spec deleted', [RED_SPEC]);
    const ownDeletion = runGate(added.cwd, ready(baseline(added.redSha), addedTip));
    expectEnding(ownDeletion, 1, changedSince(added.redSha));
    expect(listedAfter(ownDeletion, changedSince(added.redSha))).toStrictEqual([RED_SPEC]);

    const moved = makeRepo();
    const movedTip = mergeMainWith(moved, () =>
      move(moved.cwd, 'main moves a spec', [[BASE_SPEC, MAIN_MOVED_SPEC]]),
    );
    const inherited = runGate(moved.cwd, ready(baseline(moved.redSha), movedTip));
    expectEnding(inherited, 0, unchangedSince(moved.redSha));
  });
});
