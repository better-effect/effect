import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { fakeGit } from '@better-effect/zf-testkit';
import {
  closedFoldersIn,
  closedFoldersInPlan,
  plannedIn,
  processPathListIn,
  processPathsIn,
} from '../src/gate-closed-folders.ts';
import type { GateStep } from '../src/index.ts';
import { gate, setup, whyOf, WORKTREE } from './support/gate-bench.ts';
import type { Setup } from './support/gate-bench.ts';

const FILE = 'config/closed.json';
const FOLDERS = [{ folder: 'old/', instead: 'Use packages/a.' }];
const LIST = JSON.stringify({ folders: FOLDERS });
const FORK = 'f'.repeat(40);
const LISTED = { [`origin/main:${FILE}`]: LIST };

async function planStep(
  text: string,
  files: Readonly<Record<string, string>> = LISTED,
  file: string | undefined = FILE,
): Promise<GateStep | undefined> {
  const out = await run(closedFoldersInPlan({ git: fakeGit({ files }), file, text }));
  return out.kind === 'ok' ? out.value : undefined;
}

function branch(state: 'red' | 'green', patch: Setup = {}): Setup {
  const { commands } = setup().input;
  return {
    present: [`${WORKTREE}/old/new.ts`, `${WORKTREE}/old/kept.ts`],
    ...patch,
    git: {
      files: { ...LISTED, [`${FORK}:old/kept.ts`]: 'x' },
      mergeBases: { [`${WORKTREE}|origin/main`]: FORK },
      diff: 'old/new.ts\nold/kept.ts\nsrc/a.ts\n',
      ...patch.git,
    },
    input: {
      state,
      localGates: ['clean-tree', 'has-commits', 'closed-folders'],
      commands: { ...commands, closedFolders: FILE },
      ...patch.input,
    },
  };
}

const PROCESS_LIST = '{"folders":[],"processPaths":["GUIDE.md","process/"]}';

describe('the closed-folders gate: unit tests generated from this BDD description: Given a list on main of the folders that take no new file, When a plan or a branch is checked before its hand-off, Then the list is read as written and a broken list is no list (CLF-01), a plan heading with a new file of such a folder is found and a file that goes, a pattern, a fence and a file of another folder are not (CLF-02, CLF-03), the finding names the file and the place to use (CLF-04), a file that main has, no list in the config and a list that cannot be read stop nothing (CLF-05, CLF-06), a branch that adds such a file is a follow-up with the exit of its stage (CLF-07), a file of the fork point and a file that the branch removed again are no finding (CLF-08), and a git error or a missing list lets the branch go with a note (CLF-09), and a product plan that lists a process path of the same list is a follow-up (CLF-10, CLF-11)', () => {
  it('[CLF-01] a list is read as written, and a text that is no list of folders gives none (valid, invalid)', () => {
    expect(closedFoldersIn(LIST)).toStrictEqual(FOLDERS);
    expect(closedFoldersIn('{"folders":[]}')).toStrictEqual([]);
    for (const text of [
      '{',
      '[]',
      '{"folders":3}',
      '{"folders":[1]}',
      '{"folders":[{"folder":"old/"}]}',
      '{"folders":[{"folder":"old","instead":"x"}]}',
      '{"folders":[{"folder":"/","instead":"x"}]}',
    ]) {
      expect(closedFoldersIn(text)).toBeUndefined();
    }
  });

  it('[CLF-02] each file of a heading in a closed folder is found once, with or without marks around it (valid)', () => {
    const text = [
      '### `old/a.ts` (new)',
      '#### old/b.spec.ts, src/c.ts and old/d.ts:10-12',
      '### old/a.ts',
    ].join('\n');
    expect(plannedIn(text, FOLDERS)).toStrictEqual(['old/a.ts', 'old/b.spec.ts', 'old/d.ts']);
  });

  it('[CLF-03] a file that goes, a pattern, a folder, a fenced heading, a text line and another folder are not found (invalid)', () => {
    const text = [
      '### old/a.ts (removed)',
      '### old/b.ts',
      '- What: the file goes.',
      '### old/*.ts',
      '### old/folder',
      '### src/old/c.ts',
      'The file old/d.ts stays.',
      '```',
      '### old/e.ts (new)',
      '```',
      '## old/f.ts',
    ].join('\n');
    expect(plannedIn(text, FOLDERS)).toStrictEqual([]);
    expect(plannedIn('### old/g.ts (new)\n- What: holds the moved cases.', FOLDERS)).toStrictEqual([
      'old/g.ts',
    ]);
    const late = `### old/h.ts\n- What: ${'the contract of the package, '.repeat(5)}and a link goes.`;
    expect(plannedIn(late, FOLDERS)).toStrictEqual(['old/h.ts']);
  });

  it('[CLF-04] a planned new file is a follow-up that names the file, the place to use and the exit (invalid)', async () => {
    const step = await planStep('### old/new.ts (new)');
    expect(step).toMatchObject({ kind: 'follow-up', gate: 'closed-folders' });
    const text = JSON.stringify(step);
    expect(text).toContain('The plan lists a new file in a closed folder: old/new.ts.');
    expect(text).toContain('The folder old/ takes no new file. Use packages/a.');
    expect(text).toContain('Then send the plan again.');
  });

  it('[CLF-05] a planned file that main has, and a config with no list, are no finding (valid)', async () => {
    const files = { ...LISTED, 'origin/main:old/new.ts': 'x' };
    expect(await planStep('### old/new.ts', files)).toStrictEqual({ kind: 'ok' });
    const git = fakeGit({ files: LISTED });
    const off = await run(closedFoldersInPlan({ git, file: undefined, text: '### old/new.ts' }));
    expect(off).toMatchObject({ kind: 'ok', value: { kind: 'ok' } });
    expect(git.calls).toStrictEqual([]);
  });

  it('[CLF-06] a missing list, a broken list and a git error on a planned file let the plan go with a note (exceptional)', async () => {
    for (const files of [{}, { [`origin/main:${FILE}`]: '{' }]) {
      expect(await planStep('### old/new.ts', files)).toMatchObject({ kind: 'ok', unjudged: true });
    }
    const git = fakeGit({ files: LISTED });
    git.failNext('showFile', 'fatal: x', 'show-failed');
    const out = await run(closedFoldersInPlan({ git, file: FILE, text: '### old/new.ts' }));
    expect(out).toMatchObject({ kind: 'ok', value: { kind: 'ok', unjudged: true } });
  });

  it('[CLF-07] a branch that adds a file is a follow-up at red and at green, and both name the plan-gap exit (invalid)', async () => {
    const red = await gate(branch('red'));
    expect(red.result).toMatchObject({ kind: 'follow-up', gate: 'closed-folders' });
    expect(whyOf(red.result)).toContain('The branch adds a file to a closed folder: old/new.ts.');
    expect(JSON.stringify(red.result)).toContain('plan-gap hand-off, with no push');
    const green = await gate(branch('green'));
    expect(JSON.stringify(green.result)).toContain('When it is a frozen test');
  });

  it('[CLF-08] an edit of an old file, a file that is gone again and a config with no list pass (valid)', async () => {
    const edited = await gate(branch('green', { git: { diff: 'old/kept.ts\nsrc/a.ts\n' } }));
    expect(edited.result.kind).toBe('pass');
    const gone = await gate(branch('green', { present: [] }));
    expect(gone.result.kind).toBe('pass');
    const off = await gate(branch('green', { input: { commands: setup().input.commands } }));
    expect(off.result.kind).toBe('pass');
  });

  it('[CLF-09] a missing list and a git error let the branch go with a note (exceptional)', async () => {
    const bare = await gate(branch('green', { git: { files: {} } }));
    expect(bare.result.kind).toBe('pass');
    expect(JSON.stringify(bare.result)).toContain('closed-folders: not checked');
    const failed = await gate(
      branch('green', {
        tweak: (git) => {
          git.failNext('mergeBase', 'fatal: x', 'merge-base-failed');
          return git;
        },
      }),
    );
    expect(failed.result.kind).toBe('pass');
    expect(JSON.stringify(failed.result)).toContain('cannot be read');
  });

  it('[CLF-10] a product plan that lists a process path of the list on main is a follow-up that names each path (invalid)', async () => {
    const plan = [
      '## How',
      '### GUIDE.md',
      '### src/a.ts',
      '<!-- red-files',
      'process/tasks/x.md',
      '-->',
    ].join('\n');
    const git = fakeGit({ files: { [`origin/main:${FILE}`]: PROCESS_LIST } });
    const made = await run(closedFoldersInPlan({ git, file: FILE, text: plan, labels: [] }));
    expect(made).toMatchObject({ value: { kind: 'follow-up', gate: 'closed-folders' } });
    const text = JSON.stringify(made);
    expect(text).toContain('lists a process path: GUIDE.md, process/tasks/x.md.');
    expect(text).toContain('Move it to its own process change');
  });

  it('[CLF-11] a system change, a block with the link of a comment, a plan with no such path and a list with no such key pass (valid, exceptional)', () => {
    const plan = '## How\n### process/tasks/x.md\n';
    const linked = `${plan}Allowed: https://example.com/o/r/issues/1#issuecomment-22\n`;
    const paths = processPathListIn(PROCESS_LIST);
    expect(paths).toStrictEqual(['GUIDE.md', 'process/']);
    expect(processPathsIn(plan, [], paths)).toStrictEqual(['process/tasks/x.md']);
    expect(processPathsIn(plan, ['system-change'], paths)).toStrictEqual([]);
    expect(processPathsIn(linked, [], paths)).toStrictEqual([]);
    expect(processPathsIn('## How\n### docs/process/x.md\n', [], paths)).toStrictEqual([]);
    for (const text of ['{"folders":[]}', '{', '{"processPaths":"process/"}']) {
      expect(processPathListIn(text)).toStrictEqual([]);
    }
  });
});
