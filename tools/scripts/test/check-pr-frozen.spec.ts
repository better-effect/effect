import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import {
  GATE_SCRIPT,
  SOURCE,
  BASE_SPEC,
  RED_SPEC,
  SECOND_RED_SPEC,
  MERGE_SPEC,
  PLAIN_BODY,
  DRAFT_NOTICE,
  NOT_NEEDED_NOTICE,
  NEEDS_BASELINE,
  tempDirs,
  tempDir,
  cleanEnv,
  git,
  commit,
  makeRepo,
  remove,
  mergeMain,
  runGate,
  ready,
  baseline,
  changedSince,
  unchangedSince,
  linesOf,
  expectEnding,
  expectListed,
} from './support/pr-frozen.ts';
import type { Files, Repo } from './support/pr-frozen.ts';

const MERGE_BASE_TEXT = 'header\nbody\ntail\n';

const MERGE_RED_TEXT = 'header\nbody\ntail\nred case\n';

const MERGE_STRIPPED_TEXT = 'body\ntail\n';

const SPREAD_BASE_TEXT = 'header\nbody\nmiddle\ngap\ntail\n';

const SPREAD_RED_TEXT = 'header\nbody\nred case\nmiddle\ngap\ntail\n';

const SPREAD_STRIPPED_TEXT = 'body\nred case\nmiddle\ngap\ntail\n';

const SPREAD_STRIPPED_MAIN_TEXT = 'body\nmiddle\ngap\ntail\n';

const SPREAD_TAIL_MAIN_TEXT = 'body\nmiddle\ngap\ntail moved\n';

interface MergedMain {
  readonly repo: Repo;
  readonly tip: string;
}

function mergedMainRepo(): MergedMain {
  const repo = makeRepo({
    base: { [MERGE_SPEC]: MERGE_BASE_TEXT },
    red: { [MERGE_SPEC]: MERGE_RED_TEXT },
  });
  const tip = mergeMain(repo, { [MERGE_SPEC]: MERGE_STRIPPED_TEXT });
  return { repo, tip };
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('check-pr-frozen without a baseline', () => {
  it('[PF-00] the gate script exists (valid)', () => {
    expect(existsSync(GATE_SCRIPT)).toBe(true);
  });

  it('[PF-01] a draft pull request without a baseline passes (valid)', () => {
    const repo = makeRepo();
    const result = runGate(repo.cwd, {
      PR_BODY: PLAIN_BODY,
      PR_DRAFT: 'true',
      BASE_SHA: repo.baseSha,
    });
    expectEnding(result, 0, DRAFT_NOTICE);
  });

  it('[PF-02] a ready pull request that changes no frozen path needs no baseline (valid)', () => {
    const repo = makeRepo();
    git(repo.cwd, ['checkout', '-q', '-b', 'docs-only', repo.baseSha]);
    commit(repo.cwd, 'source only', { [SOURCE]: 'export const a = 2;\n' });
    const result = runGate(repo.cwd, ready(PLAIN_BODY, repo.baseSha));
    expectEnding(result, 0, NOT_NEEDED_NOTICE);
  });

  it('[PF-03] a ready pull request with frozen changes and no baseline line fails (invalid)', () => {
    const repo = makeRepo();
    const result = runGate(repo.cwd, ready(PLAIN_BODY, repo.baseSha));
    expectEnding(result, 1, NEEDS_BASELINE);
    expectListed(result, [RED_SPEC, SECOND_RED_SPEC]);
  });

  it('[PF-04] a malformed baseline line counts as no baseline (invalid)', () => {
    const repo = makeRepo();
    const result = runGate(repo.cwd, ready(`${PLAIN_BODY}\n\nRED-SHA: tbd\n`, repo.baseSha));
    expectEnding(result, 1, NEEDS_BASELINE);
    expectListed(result, [RED_SPEC, SECOND_RED_SPEC]);
  });
});

describe('check-pr-frozen with a baseline', () => {
  it('[PF-05] only other files changed after the RED commit (valid)', () => {
    const repo = makeRepo();
    commit(repo.cwd, 'green', { [SOURCE]: 'export const a = 2;\n' });
    const body = `${PLAIN_BODY}\r\n\r\nRED-SHA: ${repo.redSha}\r\n`;
    expectEnding(runGate(repo.cwd, ready(body, repo.baseSha)), 0, unchangedSince(repo.redSha));
  });

  it('[PF-06] a spec, a fixture or a snapshot changed after the RED commit fails (invalid)', () => {
    const repo = makeRepo();
    const changed: Files = {
      [RED_SPEC]: 'weakened\n',
      'pkg/fixtures/f.json': '{}\n',
      'pkg/__snapshots__/s.snap': 'snapshot\n',
    };
    commit(repo.cwd, 'green', changed);
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), repo.baseSha));
    expectEnding(result, 1, changedSince(repo.redSha));
    expectListed(result, Object.keys(changed));
  });

  it('[PF-18] a change to feature files under ai-plans/bdd needs no baseline (valid)', () => {
    const first = 'ai-plans/bdd/core/op.feature.md';
    const second = 'ai-plans/bdd/test/clock.feature.md';
    const repo = makeRepo({ base: { [first]: 'Feature: op\n', [second]: 'Feature: clock\n' } });
    git(repo.cwd, ['checkout', '-q', '-b', 'cleanup', repo.baseSha]);
    commit(repo.cwd, 'edit one feature file', { [first]: 'Feature: op changed\n' });
    remove(repo.cwd, 'delete the other', [second]);
    const changed = git(repo.cwd, ['diff', '--name-only', repo.baseSha, 'HEAD']).split('\n');
    expect(changed.toSorted()).toStrictEqual([first, second]);
    const result = runGate(repo.cwd, ready(PLAIN_BODY, repo.baseSha));
    expectEnding(result, 0, NOT_NEEDED_NOTICE);
  });

  it('[PF-07] a frozen change inherited unchanged from main is exempt (valid)', () => {
    const repo = makeRepo();
    const tip = mergeMain(repo, { [BASE_SPEC]: 'main x\n' });
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), tip));
    expectEnding(result, 0, unchangedSince(repo.redSha));
  });

  it('[PF-12] a RED test deleted after the RED commit fails (invalid)', () => {
    const repo = makeRepo();
    git(repo.cwd, ['rm', '-q', SECOND_RED_SPEC]);
    commit(repo.cwd, 'green drops a test');
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), repo.baseSha));
    expectEnding(result, 1, changedSince(repo.redSha));
    expectListed(result, [SECOND_RED_SPEC]);
  });

  it('[PF-13] a merge of main never hides a later change of a RED spec (invalid)', () => {
    const repo = makeRepo();
    const tip = mergeMain(repo, { [BASE_SPEC]: 'main x\n' });
    commit(repo.cwd, 'green', { [RED_SPEC]: 'weakened\n' });
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), tip));
    expectEnding(result, 1, changedSince(repo.redSha));
    expectListed(result, [RED_SPEC]);
    expect(linesOf(result.output)).not.toContain(BASE_SPEC);
  });

  it('[PF-14] a path that RED and main changed in the same lines is not exempt (invalid)', () => {
    const repo = makeRepo({ red: { [BASE_SPEC]: 'red x\n' } });
    const tip = mergeMain(repo, { [BASE_SPEC]: 'main x\n' }, ['-X', 'theirs']);
    expect(git(repo.cwd, ['show', `HEAD:${BASE_SPEC}`])).toBe('main x');
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), tip));
    expectEnding(result, 1, changedSince(repo.redSha));
    expectListed(result, [BASE_SPEC]);
  });

  it('[PF-15] a mode change of an inherited file fails (invalid)', () => {
    const repo = makeRepo();
    const tip = mergeMain(repo, { [BASE_SPEC]: 'main x\n' });
    git(repo.cwd, ['update-index', '--chmod=+x', BASE_SPEC]);
    commit(repo.cwd, 'green changes a mode');
    expect(git(repo.cwd, ['ls-tree', 'HEAD', '--', BASE_SPEC])).toContain('100755 blob');
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), tip));
    expectEnding(result, 1, changedSince(repo.redSha));
    expectListed(result, [BASE_SPEC]);
  });

  it('[PF-19] a path that RED and main changed and that holds their clean merge is exempt (valid)', () => {
    const { repo, tip } = mergedMainRepo();
    expect(git(repo.cwd, ['show', `HEAD:${MERGE_SPEC}`])).toBe('body\ntail\nred case');
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), tip));
    expectEnding(result, 0, unchangedSince(repo.redSha));
  });

  it('[PF-20] [regression] a line that GREEN adds to a merged RED spec fails (invalid)', () => {
    const { repo, tip } = mergedMainRepo();
    commit(repo.cwd, 'green adds a line', { [MERGE_SPEC]: `${MERGE_RED_TEXT}green line\n` });
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), tip));
    expectEnding(result, 1, changedSince(repo.redSha));
    expectListed(result, [MERGE_SPEC]);
  });

  it('[PF-21] [regression] a RED line that GREEN deletes after the merge fails (invalid)', () => {
    const { repo, tip } = mergedMainRepo();
    commit(repo.cwd, 'green drops the red case', { [MERGE_SPEC]: MERGE_STRIPPED_TEXT });
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), tip));
    expectEnding(result, 1, changedSince(repo.redSha));
    expectListed(result, [MERGE_SPEC]);
  });

  it('[PF-22] two merges of main that do not overlap RED stay exempt (valid)', () => {
    const repo = makeRepo({
      base: { [MERGE_SPEC]: SPREAD_BASE_TEXT },
      red: { [MERGE_SPEC]: SPREAD_RED_TEXT },
    });
    mergeMain(repo, { [MERGE_SPEC]: SPREAD_STRIPPED_MAIN_TEXT });
    const tip = mergeMain(repo, { [MERGE_SPEC]: SPREAD_TAIL_MAIN_TEXT });
    expect(git(repo.cwd, ['show', `HEAD:${MERGE_SPEC}`])).toBe(
      SPREAD_STRIPPED_TEXT.replace('tail\n', 'tail moved').trim(),
    );
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), tip));
    expectEnding(result, 0, unchangedSince(repo.redSha));
  });

  it('[PF-23] [regression] a mode change of a merged RED spec fails (invalid)', () => {
    const { repo, tip } = mergedMainRepo();
    git(repo.cwd, ['update-index', '--chmod=+x', MERGE_SPEC]);
    commit(repo.cwd, 'green changes a mode');
    expect(git(repo.cwd, ['ls-tree', 'HEAD', '--', MERGE_SPEC])).toContain('100755 blob');
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), tip));
    expectEnding(result, 1, changedSince(repo.redSha));
    expectListed(result, [MERGE_SPEC]);
  });

  it('[PF-24] [regression] a spec that main deleted and the branch deleted is not exempt (exceptional)', () => {
    const repo = makeRepo({
      base: { [MERGE_SPEC]: MERGE_BASE_TEXT },
      red: { [MERGE_SPEC]: MERGE_RED_TEXT },
    });
    git(repo.cwd, ['checkout', '-q', 'main']);
    const tip = remove(repo.cwd, 'main deletes the spec', [MERGE_SPEC]);
    git(repo.cwd, ['checkout', '-q', 'issue-1']);
    const merge = spawnSync('git', ['merge', '--no-ff', '--no-edit', 'main'], {
      cwd: repo.cwd,
      env: cleanEnv(),
      encoding: 'utf8',
    });
    expect(merge.status).toBe(1);
    remove(repo.cwd, 'merge main, delete the spec', [MERGE_SPEC]);
    expect(existsSync(path.join(repo.cwd, MERGE_SPEC))).toBe(false);
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), tip));
    expectEnding(result, 1, changedSince(repo.redSha));
    expectListed(result, [MERGE_SPEC]);
  });

  it('[PF-25] [regression] a conflict between RED and main that the branch resolved is not exempt (exceptional)', () => {
    const repo = makeRepo({
      base: { [MERGE_SPEC]: MERGE_BASE_TEXT },
      red: { [MERGE_SPEC]: 'header\nred body\ntail\n' },
    });
    const tip = mergeMain(repo, { [MERGE_SPEC]: 'header\nmain body\ntail\n' }, ['-X', 'theirs']);
    expect(git(repo.cwd, ['show', `HEAD:${MERGE_SPEC}`])).toBe('header\nmain body\ntail');
    const result = runGate(repo.cwd, ready(baseline(repo.redSha), tip));
    expectEnding(result, 1, changedSince(repo.redSha));
    expectListed(result, [MERGE_SPEC]);
  });

  it('[PF-26] the check leaves no temporary file and no change in the repository (exceptional)', () => {
    const { repo, tip } = mergedMainRepo();
    const scratch = tempDir('pr-frozen-scratch-');
    const variables = { ...ready(baseline(repo.redSha), tip), TMPDIR: scratch };
    expectEnding(runGate(repo.cwd, variables), 0, unchangedSince(repo.redSha));
    expect(readdirSync(scratch)).toStrictEqual([]);
    expect(git(repo.cwd, ['status', '--porcelain'])).toBe('');
    commit(repo.cwd, 'green adds a line', { [MERGE_SPEC]: `${MERGE_RED_TEXT}green line\n` });
    expectEnding(runGate(repo.cwd, variables), 1, changedSince(repo.redSha));
    expect(readdirSync(scratch)).toStrictEqual([]);
    expect(git(repo.cwd, ['status', '--porcelain'])).toBe('');
  });
});

describe('check-pr-frozen module surface', () => {
  it('[PF-27] the source module exports only main (valid)', async () => {
    const surface = await import('../check-pr-frozen.ts');
    expect(Object.keys(surface)).toStrictEqual(['main']);
  });
});
