import { fakeClock, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { serialLock } from '@better-effect/zf-model';
import {
  fakeGit,
  fakeTracker,
  SAMPLE_REPOSITORY,
  SAMPLE_TIME,
  scriptedExec,
  stopper,
} from '@better-effect/zf-testkit';
import { MARKER_TEXTS, valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder, recorded } from '@better-effect/zf-state/testkit';
import { APPEND_SCRIPT, runChangedLint } from '../src/changed-lint-run.ts';
import type { LintRun } from '../src/changed-lint-run.ts';
import type { RequestContext } from '../src/request-kinds.ts';

const TREE = '/scratch';
const FILE = 'packages/a/src/x.ts';
const GONE = 'packages/a/src/gone.ts';
const LINT = 'pnpm nx run tools:changed-lint --output-style=static';
const APPEND = `sh -c ${APPEND_SCRIPT} sh ${FILE}`;

function bed(codes: Readonly<Record<string, readonly number[]>> = {}) {
  const files = memoryFolder();
  files.texts.set(`${TREE}/${FILE}`, 'x\n');
  const exec = scriptedExec(codes);
  const git = fakeGit();
  const tracker = fakeTracker(
    { repository: SAMPLE_REPOSITORY, login: 'octo', issues: [] },
    fakeClock({ now: SAMPLE_TIME, sleep: 'virtual' }),
  );
  const context: RequestContext = {
    tracker,
    git,
    exec,
    files,
    lock: serialLock(),
    instance: 'inst-a',
    mainClone: '/main',
    worktreesFolder: '.worktrees',
    nxCacheFolder: '.nx/cache',
    builtFiles: [],
    questionQueue: 730,
    markerTexts: MARKER_TEXTS,
    rows: [],
    signal: stopper().signal,
    now: () => SAMPLE_TIME,
    record: () => recorded(),
  };
  const lint = async (own: boolean, named: readonly string[]): Promise<LintRun> => {
    const place = { tree: TREE, where: 'a scratch worktree', own };
    const input = { project: 'tools', target: 'changed-lint', files: named };
    return valueOf(await run(runChangedLint(context, place, input)));
  };
  const keys = (): string[] => exec.calls.map((c) => [c.command, ...c.args].join(' '));
  return { git, lint, keys };
}

describe('changed-lint on request: unit tests generated from this BDD description: Given a plan or a review that needs the lint of files that it does not change, When it asks for the target changed-lint with those files, Then the director adds an empty line to each existing file of a scratch worktree, runs the check and removes the lines, a worktree of the session is never touched, and a request that can read no file is refused with the reason', () => {
  it('[CLR-01] the named files that exist get an empty line, the check runs, and the files are restored (valid)', async () => {
    const b = bed({ [LINT]: [1] });
    const ran = await b.lint(false, [FILE, GONE]);
    expect(b.keys()).toStrictEqual([APPEND, LINT]);
    expect(ran).toMatchObject({ kind: 'ran', run: { line: LINT } });
    const text = ran.kind === 'ran' ? ran.run.text : '';
    expect(text).toContain('exit code: 1');
    expect(text).toContain(`one empty line added to each of: ${FILE}`);
    expect(b.git.calls).toStrictEqual([{ method: 'restorePaths', args: [TREE, [FILE]] }]);
  });

  it('[CLR-02] the own worktree of the session is checked as it is: no line is added and no file is restored (valid)', async () => {
    const b = bed();
    expect((await b.lint(true, [])).kind).toBe('ran');
    expect(b.keys()).toStrictEqual([LINT]);
    expect(b.git.calls).toStrictEqual([]);
  });

  it('[CLR-03] files with an own worktree, no files in a scratch worktree and files that do not exist are refused and run nothing (invalid)', async () => {
    const b = bed();
    expect(await b.lint(true, [FILE])).toMatchObject({ kind: 'refused' });
    expect(await b.lint(false, [])).toMatchObject({ kind: 'refused' });
    expect(await b.lint(false, [GONE])).toMatchObject({ kind: 'refused' });
    expect(b.keys()).toStrictEqual([]);
    expect(b.git.calls).toStrictEqual([]);
  });

  it('[CLR-04] an append that fails runs no check and still restores the files, and a restore that fails is named in the report (exceptional)', async () => {
    const broken = bed({ [APPEND]: [2] });
    expect(await broken.lint(false, [FILE])).toMatchObject({
      kind: 'refused',
      why: 'the empty lines were not added: exit code 2',
    });
    expect(broken.git.calls.map((call) => call.method)).toStrictEqual(['restorePaths']);
    const b = bed();
    b.git.failNext('restorePaths', 'fatal: index.lock');
    const ran = await b.lint(false, [FILE]);
    expect(ran.kind === 'ran' ? ran.run.text : '').toContain(
      'The empty lines were not removed: fatal: index.lock',
    );
  });
});
