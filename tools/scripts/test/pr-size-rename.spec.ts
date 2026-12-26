import { afterEach, describe, expect, it } from '@rstest/core';
import { reconcile } from '../pr-size.ts';
import {
  INDENT_FILES,
  NO_RENAME_CLAIM,
  PLAIN,
  RENAME_TRAILER,
  SHORT_SHA,
  TRAILER,
  claim,
  commit,
  expectFailure,
  expectPass,
  git,
  lines,
  removeTempDirs,
  renameCommit,
  repository,
  run,
  usage,
} from './support/pr-size.ts';
import type { Files, Outcome, Repo } from './support/pr-size.ts';

const RENAMED = 2100;

const LATER = 300;

const SMALL = 12;

const EXTRA = 5;

const PAIR = 'messageId -> messageID';

const GENERATED_LINE = 'etc/*.api.md linguist-generated=true\n';

const CREDITED = /Rename-only credit applied: [1-9]/u;

interface Renamed {
  readonly repo: Repo;
  readonly sha: string;
}

function renamed(count: number): Renamed {
  const repo = repository({ 'src/a.ts': usage(count, 'messageId') });
  return { repo, sha: renameCommit(repo, { 'src/a.ts': usage(count, 'messageID') }, [PAIR]) };
}

const applied = (count: number): string =>
  `pr-size: Rename-only credit applied: ${String(count)} lines`;

const verified = (sha: string, count: number, names: number): string =>
  `pr-size: Rename-only commit ${sha.slice(0, SHORT_SHA)}: ${String(count)} lines, ${String(names)} names`;

function refusalOf(outcome: Outcome, sha: string): string {
  const mark = `${NO_RENAME_CLAIM} ${sha.slice(0, SHORT_SHA)}`;
  return outcome.output.split('\n').find((line) => line.includes(mark)) ?? '';
}

const functionOf = (name: string, indent: string): string =>
  `export function f(): void {\n${usage(SMALL, name).replaceAll('step(', `${indent}step(`)}}\n`;

describe('[pr-size] rename-only commits', () => {
  afterEach(removeTempDirs);

  it('[PS-31] a rename commit of 2100 lines with its trailer is not counted', () => {
    const { repo, sha } = renamed(RENAMED);
    commit(repo, { 'src/b.ts': lines(LATER, 'later') });
    const outcome = run(repo);
    expectPass(outcome, LATER);
    expect(outcome.output).toContain(verified(sha, RENAMED, 1));
    expect(outcome.output).toContain(applied(RENAMED));
  });

  it('[PS-32] two names in one commit pass and a name inside a longer identifier is left alone', () => {
    const longer = 'step(knowMsg, 0);\nstep(nowMsgs, 0);\n';
    const repo = repository({
      'src/a.ts': `${usage(SMALL, 'nowMs')}${usage(SMALL, 'waitMs')}${longer}`,
    });
    const sha = renameCommit(
      repo,
      { 'src/a.ts': `${usage(SMALL, 'now')}${usage(SMALL, 'wait')}${longer}` },
      ['nowMs -> now', 'waitMs -> wait'],
    );
    const outcome = run(repo);
    expectPass(outcome, 0);
    expect(outcome.output).toContain(verified(sha, SMALL + SMALL, 2));
    expect(outcome.output).not.toContain(NO_RENAME_CLAIM);
  });

  it('[PS-33] a rename commit that also edits another token counts every line and names the first extra token', () => {
    const repo = repository({
      'src/a.ts': `${usage(RENAMED - 1, 'messageId')}step(alpha, 0);\n`,
    });
    const sha = renameCommit(
      repo,
      { 'src/a.ts': `${usage(RENAMED - 1, 'messageID')}step(beta, 0);\n` },
      [PAIR],
    );
    commit(repo, { 'src/b.ts': lines(LATER, 'later') });
    const outcome = run(repo);
    expect(outcome.output).toContain(
      `${NO_RENAME_CLAIM} ${sha.slice(0, SHORT_SHA)} (src/a.ts:${String(RENAMED)}:beta)`,
    );
    expectFailure(outcome, RENAMED + LATER);
  });

  it('[PS-34] [regression] the same rename with no trailer counts as today', () => {
    const repo = repository({ 'src/a.ts': usage(RENAMED, 'messageId') });
    commit(repo, { 'src/a.ts': usage(RENAMED, 'messageID') });
    expectFailure(run(repo), RENAMED);
  });

  it('[PS-35] [regression] a Rename-only line in the message body, outside the trailer block, is no trailer', () => {
    const repo = repository({ 'src/a.ts': usage(RENAMED, 'messageId') });
    commit(
      repo,
      { 'src/a.ts': usage(RENAMED, 'messageID') },
      `refactor: rename\n\n${RENAME_TRAILER} ${PAIR}\n\nThe line above is body text.`,
    );
    const outcome = run(repo);
    expectFailure(outcome, RENAMED);
    expect(outcome.output).not.toContain('Rename-only');
  });

  it.each([
    { fault: 'an arrow that is not ->', names: ['messageId => messageID'], quoted: '=>' },
    {
      fault: 'the same name twice',
      names: ['messageId -> messageId'],
      quoted: 'messageId -> messageId',
    },
    {
      fault: 'a dotted name',
      names: ['message.id -> messageID'],
      quoted: 'message.id -> messageID',
    },
    {
      fault: 'a name that starts with a digit',
      names: ['1messageId -> messageID'],
      quoted: '1messageId -> messageID',
    },
    { fault: 'no old name', names: ['-> messageID'], quoted: '-> messageID' },
    {
      fault: 'one old name with two new names',
      names: [PAIR, 'messageId -> messageid'],
      quoted: 'messageId',
    },
  ])(
    '[PS-36] a malformed trailer refuses the commit and the message quotes it: $fault',
    ({ names, quoted }) => {
      const repo = repository({ 'src/a.ts': usage(SMALL, 'messageId') });
      const sha = renameCommit(repo, { 'src/a.ts': usage(SMALL, 'messageID') }, names);
      const outcome = run(repo);
      expect(refusalOf(outcome, sha)).toContain(quoted);
      expectPass(outcome, SMALL);
    },
  );

  it.each([
    {
      change: 'an added file',
      changed: 'src/c.ts',
      counted: SMALL + EXTRA,
      prepare: (): Files => ({ 'src/c.ts': lines(EXTRA, 'extra') }),
    },
    {
      change: 'a deleted file',
      changed: 'src/b.ts',
      counted: SMALL,
      prepare: (repo: Repo): Files => {
        git(repo, 'rm', '--quiet', 'src/b.ts');
        return {};
      },
    },
    {
      change: 'a moved file',
      changed: 'src/c.ts',
      counted: SMALL,
      prepare: (repo: Repo): Files => {
        git(repo, 'mv', 'src/b.ts', 'src/c.ts');
        return {};
      },
    },
  ])(
    '[PS-37] $change in a rename commit refuses it and names the path',
    ({ changed, counted, prepare }) => {
      const repo = repository({
        'src/a.ts': usage(SMALL, 'messageId'),
        'src/b.ts': lines(EXTRA, 'kept'),
      });
      const files = { ...prepare(repo), 'src/a.ts': usage(SMALL, 'messageID') };
      const sha = renameCommit(repo, files, [PAIR]);
      const outcome = run(repo);
      expect(refusalOf(outcome, sha)).toContain(changed);
      expectPass(outcome, counted);
    },
  );

  it('[PS-38] [regression] a later commit that rewrites the renamed lines leaves the count at the rewritten lines', () => {
    const { repo } = renamed(RENAMED);
    commit(repo, { 'src/a.ts': lines(RENAMED, 'rewritten') });
    const outcome = run(repo);
    expectFailure(outcome, RENAMED);
    expect(outcome.output).not.toMatch(CREDITED);
  });

  it('[PS-39] a later commit that adds new lines to a renamed file keeps the credit for the rename lines only', () => {
    const { repo } = renamed(RENAMED);
    commit(repo, { 'src/a.ts': `${usage(RENAMED, 'messageID')}${lines(LATER, 'later')}` });
    const outcome = run(repo);
    expectPass(outcome, LATER);
    expect(outcome.output).toContain(applied(RENAMED));
  });

  it('[PS-40] [regression] a commit with both Formatter-only and Rename-only is treated as a formatter commit', () => {
    const repo = repository({ 'src/a.ts': usage(SMALL, 'messageId') });
    const sha = commit(
      repo,
      { 'src/a.ts': usage(SMALL, 'messageID') },
      `style: rename\n\n${TRAILER}\n${RENAME_TRAILER} ${PAIR}`,
    );
    const outcome = run(repo);
    expect(outcome.output).toContain(
      `Formatter-only claim does not hold for ${sha.slice(0, SHORT_SHA)}`,
    );
    expect(outcome.output).toContain(`pr-size: ${String(SMALL)} added lines`);
    expect(outcome.output).not.toContain(NO_RENAME_CLAIM);
    expect(outcome.output).not.toMatch(CREDITED);
    expect(outcome.status, outcome.output).toBe(1);
  });

  it('[PS-41] a formatter commit and a rename commit in one PR are each credited once', () => {
    const apart = repository({ ...INDENT_FILES, 'src/a.ts': usage(RENAMED, 'messageId') });
    claim(apart, { 'src/f.ts': PLAIN });
    renameCommit(apart, { 'src/a.ts': usage(RENAMED, 'messageID') }, [PAIR]);
    commit(apart, { 'src/b.ts': lines(EXTRA, 'later') });
    const separate = run(apart);
    expectPass(separate, EXTRA);
    expect(separate.output).toContain('pr-size: Formatter-only credit applied: 300 lines');
    expect(separate.output).toContain(applied(RENAMED));

    const same = repository({ ...INDENT_FILES, 'src/f.ts': functionOf('messageId', '') });
    renameCommit(same, { 'src/f.ts': functionOf('messageID', '') }, [PAIR]);
    claim(same, { 'src/f.ts': functionOf('messageID', '  ') });
    const overlapping = run(same);
    expectPass(overlapping, SMALL);
    expect(overlapping.output).not.toMatch(CREDITED);
  });

  it('[PS-42] [regression] reconcile caps a rename credit by the lines the other commits added', () => {
    const raw = new Map([['src/a.ts', RENAMED + LATER]]);
    const credit = new Map([['src/a.ts', RENAMED]]);
    expect(reconcile(raw, new Map([['src/a.ts', LATER]]), credit)).toStrictEqual({
      total: LATER,
      applied: RENAMED,
    });
    expect(reconcile(raw, new Map([['src/a.ts', RENAMED]]), credit)).toStrictEqual({
      total: RENAMED,
      applied: LATER,
    });
    expect(reconcile(raw, new Map([['src/a.ts', RENAMED + LATER + 1]]), credit)).toStrictEqual({
      total: RENAMED + LATER,
      applied: 0,
    });
  });

  it('[PS-43] [regression] a PR with no trailer prints no Rename-only line', () => {
    const repo = repository();
    commit(repo, { 'src/a.ts': lines(SMALL, 'plain') });
    const outcome = run(repo);
    expectPass(outcome, SMALL);
    expect(outcome.output).not.toContain('Rename-only');
  });

  it('[PS-44] a rename commit with its regenerated report and a new changeset keeps the credit and counts the changeset', () => {
    const repo = repository({
      '.gitattributes': GENERATED_LINE,
      'etc/a.api.md': usage(SMALL, 'messageId'),
      'src/a.ts': usage(RENAMED, 'messageId'),
    });
    const sha = renameCommit(
      repo,
      {
        '.changeset/rename.md': lines(EXTRA, 'note'),
        'etc/a.api.md': lines(SMALL, 'report'),
        'src/a.ts': usage(RENAMED, 'messageID'),
      },
      [PAIR],
    );
    const outcome = run(repo);
    expectPass(outcome, EXTRA);
    expect(outcome.output).toContain(verified(sha, RENAMED, 1));
    expect(outcome.output).not.toContain(NO_RENAME_CLAIM);
  });

  it('[PS-45] a generated page that the rename moves to a new path does not refuse the commit', () => {
    const repo = repository({
      '.gitattributes': GENERATED_LINE,
      'etc/old.api.md': lines(SMALL, 'report'),
      'src/a.ts': usage(SMALL, 'messageId'),
    });
    git(repo, 'mv', 'etc/old.api.md', 'etc/new.api.md');
    renameCommit(repo, { 'src/a.ts': usage(SMALL, 'messageID') }, [PAIR]);
    const outcome = run(repo);
    expectPass(outcome, 0);
    expect(outcome.output).toContain(applied(SMALL));
  });

  it('[PS-46] [regression] a hand-written file that moves to a generated path still refuses the commit', () => {
    const repo = repository({
      '.gitattributes': GENERATED_LINE,
      'etc/a.api.md': lines(SMALL, 'report'),
      'src/a.ts': usage(SMALL, 'messageId'),
      'src/b.ts': lines(EXTRA, 'kept'),
    });
    git(repo, 'mv', 'src/b.ts', 'etc/b.api.md');
    const sha = renameCommit(repo, { 'src/a.ts': usage(SMALL, 'messageID') }, [PAIR]);
    const outcome = run(repo);
    expect(refusalOf(outcome, sha)).toContain('etc/b.api.md');
    expectPass(outcome, SMALL);
  });

  it('[PS-47] [regression] an edit of an existing changeset in a rename commit still refuses it', () => {
    const repo = repository({
      '.changeset/kept.md': lines(EXTRA, 'kept'),
      'src/a.ts': usage(SMALL, 'messageId'),
    });
    const sha = renameCommit(
      repo,
      { '.changeset/kept.md': lines(EXTRA, 'edited'), 'src/a.ts': usage(SMALL, 'messageID') },
      [PAIR],
    );
    const outcome = run(repo);
    expect(refusalOf(outcome, sha)).toContain('.changeset/kept.md');
    expectPass(outcome, SMALL + EXTRA);
  });

  it('[PS-48] [regression] a path that only the branch marks as generated still refuses the commit', () => {
    const repo = repository({
      'etc/a.api.md': lines(EXTRA, 'report'),
      'src/a.ts': usage(SMALL, 'messageId'),
    });
    commit(repo, { '.gitattributes': GENERATED_LINE });
    const files = { 'etc/a.api.md': lines(EXTRA, 'edited'), 'src/a.ts': usage(SMALL, 'messageID') };
    const sha = renameCommit(repo, files, [PAIR]);
    const outcome = run(repo);
    expect(refusalOf(outcome, sha)).toContain('etc/a.api.md');
    expectPass(outcome, SMALL + EXTRA + 1);
  });

  it('[PS-49] [regression] an existing changeset that the trailers explain keeps its credit', () => {
    const repo = repository({
      '.changeset/kept.md': usage(EXTRA, 'messageId'),
      'src/a.ts': usage(SMALL, 'messageId'),
    });
    renameCommit(
      repo,
      {
        '.changeset/kept.md': usage(EXTRA, 'messageID'),
        'src/a.ts': usage(SMALL, 'messageID'),
      },
      [PAIR],
    );
    const outcome = run(repo);
    expectPass(outcome, 0);
    expect(outcome.output).toContain(applied(SMALL + EXTRA));
  });

  it('[PS-50] a later rename commit that edits the new changeset does not take its lines out of the count', () => {
    const repo = repository({ 'src/a.ts': usage(SMALL, 'messageId') });
    renameCommit(
      repo,
      {
        '.changeset/rename.md': usage(EXTRA, 'nowMs'),
        'src/a.ts': usage(SMALL, 'messageID'),
      },
      [PAIR],
    );
    renameCommit(repo, { '.changeset/rename.md': usage(EXTRA, 'now') }, ['nowMs -> now']);
    const outcome = run(repo);
    expectPass(outcome, EXTRA);
    expect(outcome.output).toContain(applied(SMALL));
    expect(outcome.output).not.toContain(NO_RENAME_CLAIM);
  });
});
