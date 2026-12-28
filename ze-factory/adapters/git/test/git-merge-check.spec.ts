import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { gitPort } from '../src/index.ts';
import {
  LAB_TEST_MS,
  commit,
  dropLab,
  makeLab,
  markersOf,
  realExec,
  repo,
  script,
  sh,
} from './support/real-git.ts';
import type { Lab } from './support/real-git.ts';

function build(lab: Lab): {
  readonly main: string;
  readonly port: ReturnType<typeof gitPort>;
  readonly first: string;
} {
  const main = repo(lab, 'main');
  const first = commit(lab, main, 'f.txt', 'base\n', 'first');
  const port = gitPort({ mainClone: main, exec: realExec(lab.env), env: lab.env });
  return { main, port, first };
}

function messageOf(result: {
  readonly kind: string;
  readonly error?: { readonly message: string };
}): string {
  return result.kind === 'failure' ? (result.error?.message ?? '') : result.kind;
}

describe('git merge check and commit list: unit tests generated from this BDD description: Given two branches of a main clone, When the runner checks a merge in memory or lists the commits of a range, Then branches that touch other files are clean with a tree id (ZGM-01), branches that change one line are a conflict with the file (ZGM-02), an unknown ref is a failed check although git exits 1 (ZGM-03), a merge driver of the local config is refused before the call and never runs (ZGM-04), and a range lists the foreign commits, full shas newest first (ZGM-05), the parents of a commit are listed in order (ZGM-06), and a range with a time lists only the commits made after it and refuses a text that is no time (ZGM-09)', () => {
  let lab: Lab;
  beforeEach(() => {
    lab = makeLab();
  });
  afterEach(() => {
    dropLab(lab);
  });

  it(
    '[ZGM-01] two branches that touch other files are clean with a tree id and move no ref (valid)',
    async () => {
      const { main, port, first } = build(lab);
      sh(lab, main, 'checkout', '-q', '-b', 'a');
      const a = commit(lab, main, 'a.txt', 'a\n', 'a');
      sh(lab, main, 'checkout', '-q', '-b', 'b', first);
      const b = commit(lab, main, 'b.txt', 'b\n', 'b');
      const before = sh(lab, main, 'for-each-ref', '--format=%(refname) %(objectname)');
      const checked = await run(port.mergeCheck(a, b));
      expect(checked.kind === 'ok' ? checked.value.kind : checked.kind).toBe('clean');
      expect(checked.kind === 'ok' ? checked.value.tree : '').toMatch(/^[0-9a-f]{40}$/u);
      expect(sh(lab, main, 'for-each-ref', '--format=%(refname) %(objectname)')).toBe(before);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGM-02] two branches that change one line are a conflict with the file name (invalid)',
    async () => {
      const { main, port, first } = build(lab);
      sh(lab, main, 'checkout', '-q', '-b', 'a');
      const a = commit(lab, main, 'f.txt', 'from a\n', 'a');
      sh(lab, main, 'checkout', '-q', '-b', 'b', first);
      const b = commit(lab, main, 'f.txt', 'from b\n', 'b');
      const checked = await run(port.mergeCheck(a, b));
      expect(checked.kind === 'ok' ? checked.value : checked.kind).toMatchObject({
        kind: 'conflict',
        files: ['f.txt'],
      });
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGM-03] an unknown ref and a ref that starts with a dash fail the check (exceptional)',
    async () => {
      const { port, first } = build(lab);
      expect(messageOf(await run(port.mergeCheck(first, 'deadbeef')))).toBe('merge-check-failed');
      expect(messageOf(await run(port.mergeCheck(first, '--help')))).toBe('ref-invalid: --help');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGM-04] a merge driver of the local config is refused before merge-tree and never runs (invalid)',
    async () => {
      const { main, port, first } = build(lab);
      const driver = script(lab, 'driver', 'cp "$2" "$1"');
      writeFileSync(path.join(main, '.gitattributes'), 'f.txt merge=x\n');
      sh(lab, main, 'add', '.gitattributes');
      sh(lab, main, 'commit', '-q', '-m', 'attrs');
      sh(lab, main, 'checkout', '-q', '-b', 'a');
      const a = commit(lab, main, 'f.txt', 'from a\n', 'a');
      sh(lab, main, 'checkout', '-q', '-b', 'b', first);
      const b = commit(lab, main, 'f.txt', 'from b\n', 'b');
      sh(lab, main, 'config', 'merge.x.driver', `${driver} %A %B`);
      expect(messageOf(await run(port.mergeCheck(a, b)))).toBe(
        'git-config-refused: main-clone: merge.x.driver',
      );
      expect(markersOf(lab)).toStrictEqual([]);
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGM-05] listCommits gives the foreign commits of a range, full shas, newest first, with and without merges (valid)',
    async () => {
      const { main, port, first } = build(lab);
      sh(lab, main, 'checkout', '-q', '-b', 'work');
      const one = commit(lab, main, 'a.txt', 'a\n', 'one');
      const two = commit(lab, main, 'b.txt', 'b\n', 'two');
      const listed = await run(
        port.listCommits(main, { include: 'work', exclude: [first], noMerges: true }),
      );
      expect(listed.kind === 'ok' ? listed.value : listed.kind).toStrictEqual([two, one]);
      const none = await run(
        port.listCommits(main, { include: 'work', exclude: ['work'], noMerges: false }),
      );
      expect(none.kind === 'ok' ? none.value : none.kind).toStrictEqual([]);
      expect(
        messageOf(
          await run(port.listCommits(main, { include: '-x', exclude: [], noMerges: true })),
        ),
      ).toBe('ref-invalid: -x');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGM-09] a range with a time lists only the commits made at or after it, also behind an older commit, and a text that is no time is refused (valid, invalid)',
    async () => {
      const { main, port, first } = build(lab);
      sh(lab, main, 'checkout', '-q', '-b', 'work');
      const one = commit(lab, main, 'a.txt', 'a\n', 'one');
      const since = async (time: string): ReturnType<typeof run> =>
        run(
          port.listCommits(main, {
            include: 'work',
            exclude: [first],
            noMerges: false,
            since: time,
          }),
        );
      expect(await since('2001-01-01T00:00:00Z')).toMatchObject({ kind: 'ok', value: [one] });
      expect(await since('2099-01-01T00:00:00Z')).toMatchObject({ kind: 'ok', value: [] });
      expect(
        messageOf(
          await run(
            port.listCommits(main, {
              include: 'work',
              exclude: [],
              noMerges: false,
              since: 'soon',
            }),
          ),
        ),
      ).toBe('since-invalid: soon');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGM-06] parentsOf gives the parents of a merge in order, one parent of an own commit, none of the root, and refuses a dash name (valid, invalid, exceptional)',
    async () => {
      const { main, port, first } = build(lab);
      sh(lab, main, 'checkout', '-q', '-b', 'a');
      const a = commit(lab, main, 'a.txt', 'a\n', 'a');
      sh(lab, main, 'checkout', '-q', 'main');
      const b = commit(lab, main, 'b.txt', 'b\n', 'b');
      sh(lab, main, 'merge', '--no-ff', '-q', '-m', 'merge', 'a');
      const merge = sh(lab, main, 'rev-parse', 'HEAD');
      const parents = async (sha: string): Promise<unknown> => {
        const read = await run(port.parentsOf(main, sha));
        return read.kind === 'ok' ? read.value : messageOf(read);
      };
      expect(await parents(merge)).toStrictEqual([b, a]);
      expect(await parents(a)).toStrictEqual([first]);
      expect(await parents(first)).toStrictEqual([]);
      expect(await parents('--help')).toBe('ref-invalid: --help');
      expect(await parents('e'.repeat(40))).toMatch(/^git /u);
    },
    LAB_TEST_MS,
  );
});

describe('git merged commit: unit tests generated from this BDD description: Given two branches of a main clone, When the runner asks for the merge of them as a commit, Then a clean merge gives a commit with two parents, the merged tree and no conflicts, and moves no ref (ZGM-06), a merge with a conflict gives a commit whose tree holds the markers and lists the file (ZGM-07), and an unknown ref and a ref that starts with a dash fail with no commit made (ZGM-08)', () => {
  let lab: Lab;
  beforeEach(() => {
    lab = makeLab();
  });
  afterEach(() => {
    dropLab(lab);
  });

  it(
    '[ZGM-06] a clean merge is a commit with two parents and the merged files, and no ref moves (valid)',
    async () => {
      const { main, port, first } = build(lab);
      sh(lab, main, 'checkout', '-q', '-b', 'a');
      const a = commit(lab, main, 'a.txt', 'a\n', 'a');
      sh(lab, main, 'checkout', '-q', '-b', 'b', first);
      const b = commit(lab, main, 'b.txt', 'b\n', 'b');
      const before = sh(lab, main, 'for-each-ref', '--format=%(refname) %(objectname)');
      const made = await run(port.mergedCommit(a, b, 'scratch merge of #7'));
      const sha = made.kind === 'ok' ? made.value.sha : '';
      expect(sha).toMatch(/^[0-9a-f]{40}$/u);
      expect(made.kind === 'ok' ? made.value.conflicts : undefined).toStrictEqual([]);
      expect(sh(lab, main, 'rev-list', '--parents', '-n', '1', sha).trim()).toBe(
        `${sha} ${a} ${b}`,
      );
      expect(sh(lab, main, 'show', `${sha}:a.txt`)).toBe('a');
      expect(sh(lab, main, 'show', `${sha}:b.txt`)).toBe('b');
      expect(sh(lab, main, 'log', '-1', '--format=%s', sha).trim()).toBe('scratch merge of #7');
      expect(sh(lab, main, 'for-each-ref', '--format=%(refname) %(objectname)')).toBe(before);
      expect(sh(lab, main, 'status', '--porcelain')).toBe('');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGM-07] a merge with a conflict gives a commit with the markers in the file and lists the file (valid)',
    async () => {
      const { main, port, first } = build(lab);
      sh(lab, main, 'checkout', '-q', '-b', 'a');
      const a = commit(lab, main, 'f.txt', 'one\n', 'a');
      sh(lab, main, 'checkout', '-q', '-b', 'b', first);
      const b = commit(lab, main, 'f.txt', 'two\n', 'b');
      const made = await run(port.mergedCommit(a, b, 'scratch merge of #8'));
      const value = made.kind === 'ok' ? made.value : undefined;
      expect(value?.conflicts).toStrictEqual(['f.txt']);
      expect(sh(lab, main, 'show', `${value?.sha ?? ''}:f.txt`)).toContain('<<<<<<<');
    },
    LAB_TEST_MS,
  );

  it(
    '[ZGM-08] an unknown ref and a ref that starts with a dash fail and make no commit (exceptional)',
    async () => {
      const { main, port } = build(lab);
      const objects = sh(lab, main, 'count-objects', '-v');
      const unknown = await run(port.mergedCommit('main', 'no-such-ref', 'x'));
      const dash = await run(port.mergedCommit('--all', 'main', 'x'));
      expect(unknown.kind).toBe('failure');
      expect(dash.kind).toBe('failure');
      expect(sh(lab, main, 'count-objects', '-v')).toBe(objects);
    },
    LAB_TEST_MS,
  );
});
