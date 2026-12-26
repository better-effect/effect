import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from '@rstest/core';
import { countAddedLines, isExempt, labelsOf } from '../pr-size.ts';
import type { PrIdentity } from '@better-effect/tools-changed-files/pr-identity';
import { fixtureGit } from '@better-effect/tools-test-support/isolated-git';
import {
  BODY_LINES,
  INDENT_FILES,
  PLAIN,
  REPO_ROOT,
  SHORT_SHA,
  added,
  claim,
  cleanEnvironment,
  commit,
  expectFailure,
  expectPass,
  expectWarning,
  git,
  lines,
  removeTempDirs,
  repository,
  run,
  tempDir,
} from './support/pr-size.ts';
import type { Files, Repo } from './support/pr-size.ts';

const GENERATED_FILES: Files = {
  '.gitattributes': [
    'docs/migration/exports/** linguist-generated=true',
    'docs/migration/exports/manual.md linguist-generated=false',
    '/pnpm-lock.yaml linguist-generated=true',
    '',
  ].join('\n'),
};

afterEach(removeTempDirs);

describe('[pr-size] added lines', () => {
  it('[PS-01] more deletions than additions passes with the warning', () => {
    const repo = repository({ 'src/old.ts': lines(3000, 'old') });
    rmSync(path.join(repo.cwd, 'src/old.ts'));
    commit(repo, { 'src/new.ts': lines(1500, 'fresh') });

    expectWarning(run(repo), 1500);
  });

  it('[PS-02] 2001 added lines fail and name the count, the limit and the exception route', () => {
    const outcome = run(added(2001));

    expect(outcome.output).toContain(
      'pr-size: 2001 added lines is above the limit of 2000; split the PR (ai-sdlc/responsibilities/plan/split-a-large-issue.md)',
    );
    expect(outcome.status, outcome.output).toBe(1);
  });

  it('[PS-03] 1000 added lines pass without a warning', () => {
    expectPass(run(added(1000)), 1000);
  });

  it('[PS-03] 2000 added lines pass with the warning', () => {
    expectWarning(run(added(2000)), 2000);
  });

  it('[PS-04] a pull request that only deletes passes without a warning', () => {
    const repo = repository({ 'src/old.ts': lines(2500, 'old') });
    rmSync(path.join(repo.cwd, 'src/old.ts'));
    commit(repo);

    expectPass(run(repo), 0);
  });

  it('[PS-05] a binary file and a pure rename count 0, and an unusual path is one path', () => {
    const repo = repository({ 'src/old.ts': lines(40, 'moved') });
    renameSync(path.join(repo.cwd, 'src/old.ts'), path.join(repo.cwd, 'src/renamed.ts'));
    commit(repo, {
      'src/blob.bin': `\u0000\n${lines(50, 'blob')}`,
      'src/a b → ü.ts': lines(3, 'odd'),
    });

    expectPass(run(repo), 3);
  });

  it('[PS-05] the numstat reader keys each record by its whole path, a rename by the new one', () => {
    const numstat = [
      '3\t0\tsrc/a b → ü.ts\u0000',
      '2\t1\t\u0000src/old name.ts\u0000src/new → name.ts\u0000',
      '-\t-\tsrc/blob.bin\u0000',
    ].join('');

    const counted = countAddedLines(numstat, new Set());

    expect(counted.get('src/a b → ü.ts')).toBe(3);
    expect(counted.get('src/new → name.ts')).toBe(2);
    expect(counted.get('src/blob.bin')).toBe(0);
    expect(counted.has('src/old name.ts')).toBe(false);
  });

  it('[PS-13] the numstat reader ignores blank input and a record that is not numstat', () => {
    expect(countAddedLines('', new Set()).size).toBe(0);

    const counted = countAddedLines(
      'not a record\u00004\t0\tsrc/a.ts\u00009\t0\tgen/a.ts\u0000',
      new Set(['gen/a.ts']),
    );

    expect([...counted]).toEqual([['src/a.ts', 4]]);
  });
});

describe('[pr-size] the label that lifts the limit: Given a pull request above the hard limit, When its labels hold epic-merge, Then the gate passes and names the label, and any other label list keeps the limit. These tests are generated from this BDD description.', () => {
  it('[PS-30] valid: 2001 added lines pass with the label and the output names the count and the label', () => {
    const outcome = run(added(2001), { PR_SIZE_LABELS: 'stage:code-review,epic-merge' });

    expect(outcome.output).toContain(
      'pr-size: 2001 added lines; the label epic-merge lifts the limit of 2000 for this pull request',
    );
    expect(outcome.status, outcome.output).toBe(0);
  });

  it('[PS-31] invalid: 2001 added lines fail with other labels, with a label that only contains the name and with no label', () => {
    for (const labels of ['stage:code-review', 'not-epic-merge,epic-merge-2', '']) {
      const outcome = run(added(2001), { PR_SIZE_LABELS: labels });

      expect(outcome.output, labels).toContain('is above the limit of 2000');
      expect(outcome.status, outcome.output).toBe(1);
    }
  });

  it('[PS-32] exceptional: a missing label list is no label, spaces around a name are ignored, and a small pull request keeps its ordinary line', () => {
    expect(isExempt('')).toBe(false);
    expect(isExempt(' epic-merge , other')).toBe(true);
    expect(isExempt('EPIC-MERGE')).toBe(false);
    const small = run(added(10), { PR_SIZE_LABELS: 'epic-merge' });
    expect(small.output).toContain('pr-size: 10 added lines (limit 2000');
    expect(small.status, small.output).toBe(0);
  });

  it('[PS-34] valid: with no label variable the labels come from the reader, asked for the repository and the number of the pull request', () => {
    const asked: string[] = [];
    const read = (name: string, pr: number): string => {
      asked.push(`${name}#${String(pr)}`);
      return 'epic-merge';
    };
    const identity: PrIdentity = { pr: 3574, queue: true, note: undefined };

    expect(labelsOf({ GITHUB_REPOSITORY: 'better-effect/effect' }, identity, read)).toBe(
      'epic-merge',
    );
    expect(asked).toEqual(['better-effect/effect#3574']);
  });

  it('[PS-35] invalid: no pull request number or a repository name that is not owner/name asks no reader and gives no label', () => {
    const read = (): string => 'epic-merge';
    const known: PrIdentity = { pr: 3574, queue: false, note: undefined };
    const unknown: PrIdentity = { pr: undefined, queue: false, note: 'none' };

    expect(labelsOf({ GITHUB_REPOSITORY: 'better-effect/effect' }, unknown, read)).toBe('');
    expect(labelsOf({ GITHUB_REPOSITORY: '../x y' }, known, read)).toBe('');
    expect(labelsOf({}, known, read)).toBe('');
  });

  it('[PS-36] exceptional: a given label variable wins over the reader, and 2001 lines with no variable and no pull request keep the limit', () => {
    const read = (): string => 'epic-merge';
    const known: PrIdentity = { pr: 3574, queue: false, note: undefined };

    expect(
      labelsOf({ GITHUB_REPOSITORY: 'better-effect/effect', PR_SIZE_LABELS: '' }, known, read),
    ).toBe('');
    const outcome = run(added(2001));
    expect(outcome.output).toContain('is above the limit of 2000');
    expect(outcome.status, outcome.output).toBe(1);
  });
});

describe('[pr-size] base and history', () => {
  it('[PS-06] a base that does not exist exits 2 and says to fetch the full history', () => {
    const outcome = run(added(1), { PR_SIZE_BASE: 'nowhere' });

    expect(outcome.output).toContain(
      'no merge base with nowhere; fetch the full history (fetch-depth: 0)',
    );
    expect(outcome.status, outcome.output).toBe(2);
  });

  it('[PS-06] without a configured base the check uses origin/main and never passes silently', () => {
    const outcome = run(added(1), { PR_SIZE_BASE: undefined });

    expect(outcome.output).toContain('no merge base with origin/main;');
    expect(outcome.status, outcome.output).toBe(2);
  });

  it('[PS-06] a shallow clone has no merge base and exits 2', () => {
    const source = added(1);
    git(source, 'checkout', '--quiet', 'main');
    commit(source, { 'src/main.ts': lines(1, 'main') });
    const root = tempDir();
    const clone: Repo = { cwd: path.join(root, 'clone'), env: cleanEnvironment(root) };
    fixtureGit(
      root,
      [
        'clone',
        '--quiet',
        '--depth=1',
        '--no-single-branch',
        '--branch=issue-740',
        pathToFileURL(source.cwd).href,
        clone.cwd,
      ],
      clone.env,
    );

    const outcome = run(clone, { PR_SIZE_BASE: 'origin/main' });

    expect(outcome.output).toContain('no merge base with origin/main; fetch the full history');
    expect(outcome.status, outcome.output).toBe(2);
  });
});

describe('[pr-size] generated paths', () => {
  it('[PS-07] lines under a generated path are not counted', () => {
    const repo = repository(GENERATED_FILES);
    commit(repo, {
      'docs/migration/exports/a b → ü.md': lines(5000, 'page'),
      'pnpm-lock.yaml': lines(700, 'lock'),
      'src/new.ts': lines(900, 'hand'),
    });

    expectPass(run(repo), 900);
  });

  it('[PS-07] handwritten lines above the limit fail whatever the generated lines are', () => {
    const repo = repository(GENERATED_FILES);
    commit(repo, {
      'docs/migration/exports/a.md': lines(3000, 'page'),
      'src/new.ts': lines(2001, 'hand'),
    });

    expectFailure(run(repo), 2001);
  });

  it('[PS-07] a look-alike path and a path marked false are counted', () => {
    const repo = repository(GENERATED_FILES);
    commit(repo, {
      'src/docs/migration/exports/x.ts': lines(10, 'nested'),
      'docs/migration/exports-notes.md': lines(11, 'notes'),
      'packages/x/pnpm-lock.yaml': lines(12, 'lock'),
      'docs/migration/exports/manual.md': lines(13, 'manual'),
      'docs/migration/exports/real.md': lines(14, 'real'),
    });

    expectPass(run(repo), 46);
  });

  it('[PS-07] for a rename the new path decides', () => {
    const repo = repository({
      ...GENERATED_FILES,
      'src/in.md': lines(30, 'inward'),
      'docs/migration/exports/out.md': lines(30, 'outward'),
    });
    rmSync(path.join(repo.cwd, 'src/in.md'));
    rmSync(path.join(repo.cwd, 'docs/migration/exports/out.md'));
    commit(repo, {
      'docs/migration/exports/in.md': `${lines(30, 'inward')}${lines(5, 'more')}`,
      'src/out.md': `${lines(30, 'outward')}${lines(7, 'extra')}`,
    });

    expectPass(run(repo), 7);
  });

  it('[PS-07] a folder that only the candidate marks is counted', () => {
    const repo = repository(GENERATED_FILES);
    commit(repo, {
      '.gitattributes': `${GENERATED_FILES['.gitattributes'] ?? ''}new/** linguist-generated=true\n`,
      'new/a.ts': lines(2001, 'self'),
    });

    expectFailure(run(repo), 2002);
  });

  it('[PS-07] a folder whose marker the candidate deletes is counted', () => {
    const repo = repository({ '.gitattributes': 'gen/** linguist-generated=true\n' });
    commit(repo, { '.gitattributes': '', 'gen/a.ts': lines(2001, 'kept') });

    expectFailure(run(repo), 2001);
  });

  it('[PS-07] a marker that is restored only in the working tree does not hide committed lines', () => {
    const repo = repository({ '.gitattributes': 'gen/** linguist-generated=true\n' });
    commit(repo, { '.gitattributes': '', 'gen/a.ts': lines(2001, 'kept') });
    writeFileSync(path.join(repo.cwd, '.gitattributes'), 'gen/** linguist-generated=true\n');

    expectFailure(run(repo), 2001);
  });

  it('[PS-14] the repository declares its generated paths in .gitattributes alone', async () => {
    const attributes = readFileSync(path.join(REPO_ROOT, '.gitattributes'), 'utf8')
      .split('\n')
      .filter((line) => line.includes('linguist-generated'));
    const answers = fixtureGit(
      REPO_ROOT,
      [
        'check-attr',
        'linguist-generated',
        '--',
        'docs/migration/exports/core.md',
        'pnpm-lock.yaml',
        'tools/scripts/pr-size.ts',
      ],
      cleanEnvironment(tempDir()),
    );
    const exported = Object.keys(await import('../pr-size.ts'));

    expect(attributes.length).toBeGreaterThan(0);
    expect(attributes.filter((line) => !/\slinguist-generated=true(?:\s|$)/u.test(line))).toEqual(
      [],
    );
    expect(answers.trim().split('\n')).toEqual([
      'docs/migration/exports/core.md: linguist-generated: true',
      'pnpm-lock.yaml: linguist-generated: true',
      'tools/scripts/pr-size.ts: linguist-generated: unspecified',
    ]);
    expect(exported.filter((name) => name.includes('GENERATED_PATHS'))).toEqual([]);
  });

  it.each(['-diff', 'binary'])(
    '[PS-22] a candidate attribute %s cannot hide added lines',
    (attribute) => {
      const repo = repository();
      commit(repo, {
        '.gitattributes': `src/** ${attribute}\n`,
        'src/new.ts': lines(2001, 'hidden'),
        'src/blob.bin': `\u0000\n${lines(40, 'blob')}`,
      });

      expectFailure(run(repo), 2002);
    },
  );

  it('[PS-22] a formatter commit under such an attribute still prints its raw and -w counts', () => {
    const repo = repository(INDENT_FILES);
    commit(repo, { '.gitattributes': 'src/** -diff\n' });
    const formatter = claim(repo, { 'src/f.ts': PLAIN });

    const outcome = run(repo);

    expect(outcome.output).toContain(`Formatter-only commit ${formatter.slice(0, SHORT_SHA)}`);
    expect(outcome.output).toContain(`: ${String(BODY_LINES)} raw, 0 with -w`);
    expectPass(outcome, 1);
  });
});
