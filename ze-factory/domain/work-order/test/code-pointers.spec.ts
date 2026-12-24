import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { fakeGit } from '@better-effect/zf-testkit';
import { valueOf } from '@better-effect/zf-process-rules/testkit';
import {
  codePointers,
  codePointersOf,
  diffPointersOf,
  issuePointersOf,
  POINTER_LIMIT,
  RANGE_LIMIT,
  siblingSpecOf,
  trackedFilesOf,
} from '../src/code-pointers.ts';

const FILES = [
  'packages/a/src/x.ts',
  'packages/a/test/x.spec.ts',
  'packages/a/src/index.ts',
  'packages/b/src/index.ts',
  'packages/c/src/index.ts',
  'packages/d/src/index.ts',
  'packages/b/src/two.ts',
  'packages/c/src/two.ts',
];
const HEAD = (path: string): string =>
  `diff --git a/${path} b/${path}\nindex 1..2 100644\n--- a/${path}\n+++ b/${path}\n`;

describe('code-pointers: unit tests generated from this BDD description: Given a diff, an issue body and the tracked files, When the code pointers are built, Then each file of the diff has the lines of its hunks (CPT-01), a deleted, a renamed and a binary file are named with no wrong line (CPT-02), a short name of the issue becomes a full path with its lines (CPT-03), a name that is unsafe, unknown or matches many files is dropped or noted (CPT-04), the diff wins over the issue, the spec stands beside its source and the list is bounded (CPT-05), and the read of the tracked files can fail without an error (CPT-06)', () => {
  it('[CPT-01] a file of the diff has one range for each hunk, and text of the change is no header (valid)', () => {
    const patch = `${HEAD('packages/a/src/x.ts')}@@ -1,2 +1,4 @@ top\n+++ b/fake.ts\n+a\n@@ -9 +12 @@\n-b\n+c\n`;
    expect(diffPointersOf(patch)).toStrictEqual([
      { path: 'packages/a/src/x.ts', from: 'diff', ranges: ['1-4', '12'] },
    ]);
    const many = Array.from({ length: 8 }, (_, at) => `@@ -1 +${String(at + 1)} @@\n+a\n`).join('');
    expect(diffPointersOf(`${HEAD('a/b.ts')}${many}`)[0]?.ranges).toStrictEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      `and ${String(8 - RANGE_LIMIT)} more`,
    ]);
  });

  it('[CPT-02] a deleted file has a note, a renamed file has its new name, a file with no text part and an unsafe name are left out (exceptional)', () => {
    const deleted =
      'diff --git a/a/old.ts b/a/old.ts\ndeleted file mode 100644\n--- a/a/old.ts\n+++ /dev/null\n@@ -1,3 +0,0 @@\n-a\n';
    const renamed =
      'diff --git a/a/one.ts b/a/two.ts\nsimilarity index 100%\nrename from a/one.ts\nrename to a/two.ts\n';
    const binary = 'diff --git a/a.png b/a.png\nBinary files a/a.png and b/a.png differ\n';
    expect(
      diffPointersOf(`${deleted}${renamed}${binary}${HEAD('../x.ts')}${HEAD('a/`b`.ts')}`),
    ).toStrictEqual([
      { path: 'a/old.ts', from: 'diff', ranges: [], note: 'deleted by the branch' },
      { path: 'a/two.ts', from: 'diff', ranges: [] },
    ]);
    expect(diffPointersOf('')).toStrictEqual([]);
    expect(diffPointersOf('not readable')).toStrictEqual([]);
  });

  it('[CPT-03] a short name with one match becomes its full path and keeps each line range once (valid)', () => {
    expect(
      issuePointersOf('Edit `x.ts:3-9`, then `x.ts:20`, again `x.ts:3-9`.', FILES),
    ).toStrictEqual([{ path: 'packages/a/src/x.ts', from: 'issue', ranges: ['3-9', '20'] }]);
    expect(issuePointersOf('`two.ts`', FILES).map((pointer) => pointer.note)).toStrictEqual([
      'one of 2 files that end so',
      'one of 2 files that end so',
    ]);
  });

  it('[CPT-04] a path with .., an absolute path, plain text and an unknown short name are dropped, a new path and a common name with a folder get a note (invalid)', () => {
    expect(issuePointersOf('`../x.ts` `/etc/a.ts` x.ts `none.ts` `index.ts`', FILES)).toStrictEqual(
      [],
    );
    expect(issuePointersOf('`packages/a/src/new.ts` `src/index.ts:4`', FILES)).toStrictEqual([
      { path: 'packages/a/src/new.ts', from: 'issue', ranges: [], note: 'no such file yet' },
      { path: 'src/index.ts', from: 'issue', ranges: ['4'], note: '4 files end so' },
    ]);
  });

  it('[CPT-05] a file of both lists stands once with the lines of the diff, a source names its spec, and the list stops at the limit (valid)', () => {
    const patch = `${HEAD('packages/a/src/x.ts')}@@ -1 +1 @@\n+a\n`;
    expect(codePointersOf({ patch, body: '`x.ts:50`', files: FILES })).toStrictEqual([
      {
        path: 'packages/a/src/x.ts',
        from: 'diff',
        ranges: ['1'],
        spec: 'packages/a/test/x.spec.ts',
      },
    ]);
    const both = codePointersOf({ patch, body: '`x.spec.ts`', files: FILES });
    expect(both.map((pointer) => pointer.spec)).toStrictEqual([undefined, undefined]);
    const body = Array.from({ length: 50 }, (_, at) => `\`a/f${String(at)}.ts\``).join(' ');
    expect(codePointersOf({ patch: '', body, files: FILES })).toHaveLength(POINTER_LIMIT);
    expect(siblingSpecOf('docs/a.md', FILES)).toBeUndefined();
    expect(siblingSpecOf('packages/b/src/two.ts', FILES)).toBeUndefined();
  });

  it('[CPT-06] the tracked files come from the index, a failed read leaves a path unchecked and a short name out, and merge has no pointers (exceptional)', async () => {
    const git = fakeGit({ tags: `H packages/a/src/x.ts\0S packages/a/a file.md\0` });
    const input = { state: 'plan' as const, tree: '/main', patch: '', body: '`x.ts` `a/new.ts`' };
    expect(
      valueOf(await run(codePointers(git, input))).map((pointer) => pointer.path),
    ).toStrictEqual(['packages/a/src/x.ts', 'a/new.ts']);
    expect(trackedFilesOf('H a.ts\0S b c.md\0')).toStrictEqual(['a.ts', 'b c.md']);
    git.failNext('indexTags', 'broken');
    expect(valueOf(await run(codePointers(git, input)))).toStrictEqual([
      {
        path: 'a/new.ts',
        from: 'issue',
        ranges: [],
        note: 'not checked: the director could not list the files',
      },
    ]);
    expect(valueOf(await run(codePointers(git, { ...input, state: 'merge' })))).toStrictEqual([]);
  });
});
