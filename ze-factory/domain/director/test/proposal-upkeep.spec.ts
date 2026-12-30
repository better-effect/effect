import { describe, it, expect } from '@rstest/core';
import { err, ok, run as runOp } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { GitError } from '@better-effect/zf-model';
import type { ExecRule } from '@better-effect/zf-testkit';
import { SAMPLE_ISSUE } from '@better-effect/zf-testkit';
import { tsconfigPath } from '@better-effect/zf-worktrees';
import { finishBench, prepareFiles, runFinish, WORKTREE } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';
import {
  NEEDS_PERSON_TEXT,
  changedBy,
  manifestPath,
  printedLines,
} from '../src/proposal-upkeep.ts';

const base = 'b'.repeat(40);
const after = 'c'.repeat(40);
const change = { base, message: 'Add the plan-shape package' };
const LOCKFILE = 'pnpm-lock.yaml';
const LOCK_ONLY = 'pnpm install --lockfile-only --offline --ignore-scripts';
const LINK = 'pnpm install --frozen-lockfile --offline --ignore-scripts';
const SYNC = 'pnpm nx sync';
const NEW_PACKAGE = [
  '?? packages/tools/plan-shape/package.json',
  '?? packages/tools/plan-shape/project.json',
  ' M tsconfig.json',
];
const BASE_RULES: readonly ExecRule[] = [
  { match: ['node', 'clean-room'], output: { stdout: 'clean-room: 0 shared lines' } },
  {
    match: ['pnpm', 'preflight'],
    output: {
      stdout: ['build-lint', 'affected', 'repository', 'no-stubs']
        .map((s) => `${s}  1.0s  ok`)
        .join('\n'),
    },
  },
  { match: ['pnpm', 'install'] },
  { match: ['pnpm', 'nx'] },
];

const FILL = 'pnpm install --lockfile-only --ignore-scripts';
const NO_META = 'Error: ERR_PNPM_NO_OFFLINE_META  no metadata';
const MANIFEST = [' M packages/x/package.json'];

function lockOf(...names: readonly string[]): string {
  const entries = names.map((name) => `  ${name}:\n    resolution: {integrity: sha512-x}\n`);
  return `---\nlockfileVersion: '9.0'\npackages:\n${entries.join('')}`;
}

const MAIN_LOCK = lockOf('pako@2.1.0', 'a@1.0.0');
const SAME_LOCKS = {
  head: lockOf('a@1.0.0'),
  main: lockOf('a@1.0.0'),
  tree: lockOf('a@1.0.0'),
};

function missingThen(outputs: NonNullable<ExecRule['outputs']>): ExecRule {
  return { match: ['pnpm', 'install', '--lockfile-only', '--offline'], outputs };
}

interface Script {
  readonly lines: readonly string[];
  readonly lock?: readonly string[];
  readonly sync?: readonly string[];
  readonly failStatusAfter?: string;
  readonly failStage?: (paths: readonly string[]) => boolean;
  readonly locks?: { readonly head: string; readonly main: string; readonly tree: string };
  readonly failShow?: string;
  readonly noPrivate?: boolean;
}

function seedOf(rules: readonly ExecRule[], script: Script): FinishSeed {
  const { locks, lines } = script;
  const files =
    locks === undefined
      ? {}
      : {
          files: {
            [`${base}:${LOCKFILE}`]: locks.head,
            [`origin/main:${LOCKFILE}`]: locks.main,
          },
        };
  const tree = locks === undefined ? {} : { texts: { [`${WORKTREE}/${LOCKFILE}`]: locks.tree } };
  return {
    ...tree,
    state: 'green',
    orderPatch: { workflow: { name: 'Features', expedited: false } },
    git: { head: base, status: lines, ...files },
    effects: [],
    noReleaseReason: true,
    result: { outcome: 'needs-input', change },
    rules: [...rules, ...BASE_RULES],
  };
}

async function started(seed: FinishSeed): Promise<FinishBench> {
  const b = finishBench(seed);
  await prepareFiles(b, { ...seed, resultText: JSON.stringify({ ...b.input.result, change }) });
  return b;
}

function failing<T>(): Op<T, GitError> {
  return async () => Promise.resolve(err(new GitError({ message: 'boom', args: [], stderr: '' })));
}

function scripted(b: FinishBench, script: Script): FinishBench {
  const words = (): string[] =>
    b.exec.calls.map((call) => `${call.command} ${call.args.join(' ')}`);
  const seen = (start: string): boolean => words().some((word) => word.startsWith(start));
  const moved = (): boolean => b.git.calls.some((c) => c.method === 'commitStaged');
  const extra = (): string[] => [
    ...(seen(LOCK_ONLY) ? (script.lock ?? []) : []),
    ...(seen(SYNC) ? (script.sync ?? []) : []),
  ];
  const failsStatus = (): boolean =>
    script.failStatusAfter !== undefined && seen(script.failStatusAfter);
  return {
    ...b,
    deps: {
      ...b.deps,
      ...(script.locks === undefined || script.noPrivate === true
        ? {}
        : { privateDirOf: () => '/private' }),
      git: {
        ...b.deps.git,
        showFile: (ref, file) =>
          ref === script.failShow ? failing<string | undefined>() : b.deps.git.showFile(ref, file),
        status: () =>
          failsStatus()
            ? failing<readonly string[]>()
            : async () => Promise.resolve(ok(moved() ? [] : [...script.lines, ...extra()])),
        stagePaths: (cwd, paths) =>
          script.failStage?.(paths) === true
            ? failing<undefined>()
            : b.deps.git.stagePaths(cwd, paths),
        head: () => async () => Promise.resolve(ok(moved() ? after : base)),
        countCommits: (cwd, range) =>
          range.includes('..origin/issue-')
            ? async () => Promise.resolve(ok(0))
            : b.deps.git.countCommits(cwd, range),
      },
    },
  };
}

async function run(script: Script, rules: readonly ExecRule[] = []): Promise<FinishBench> {
  const b = scripted(await started(seedOf(rules, script)), script);
  if (script.locks !== undefined) {
    await runOp(b.files.runs.write(WORKTREE, LOCKFILE, script.locks.tree));
  }
  await runFinish(b);
  return b;
}

function upkeepCalls(b: FinishBench): string[] {
  return b.exec.calls
    .map((call) => `${call.command} ${call.args.join(' ')}`)
    .filter((word) => word.startsWith('pnpm install') || word === SYNC);
}

function stagedOf(b: FinishBench): readonly unknown[] {
  return b.git.calls.filter((c) => c.method === 'stagePaths').map((c) => c.args[1]);
}

function committed(b: FinishBench): number {
  return b.git.calls.filter((c) => c.method === 'commitStaged').length;
}

function said(b: FinishBench): string {
  return b.followUps.map((each) => each.lines.join(' | ')).join(' || ');
}

function traceOf(b: FinishBench): string {
  return (
    b.tracker
      .commentsOf(SAMPLE_ISSUE)
      .map((comment) => comment.body)
      .find((body) => body.startsWith('TRACE')) ?? ''
  );
}

const PNPM_LINES =
  'Error:   × installing dependencies\n  ╰─▶ Failed to resolve left-pad@1.3.0\n\n  help: add it\n';

describe('workspace upkeep of an edit: unit tests generated from this BDD description: Given a change of a model that changed a workspace manifest, a project file or a tsconfig file, When the director commits the change, Then it updates the lockfile offline with the argument array of pnpm, stages the lockfile when it changed, links the workspace and commits once (PUP-01), a change with no such file runs none of these commands (PUP-02), a failed lockfile step, a failed link and a failed nx sync make no commit and give the model a follow-up with the first lines of the pnpm output, and the lockfile follow-up says that a new external dependency needs a person (PUP-03, PUP-04, PUP-05, PUP-06), nx sync stages only the tsconfig files that it changed (PUP-07), a lockfile that did not change is not staged and nothing is linked (PUP-08), a failed status read or a failed stage ends the run with director-commit-failed (PUP-09, PUP-10), and the path rules and the output rules are pure (PUP-11, PUP-12)', () => {
  it('[PUP-01] a new package.json runs the lockfile step offline, stages the lockfile, links the workspace, runs nx sync and commits once, all in the worktree with the prepare environment and one heavy job each (valid)', async () => {
    const b = await run({ lines: NEW_PACKAGE, lock: [` M ${LOCKFILE}`] });
    expect(upkeepCalls(b)).toStrictEqual([LOCK_ONLY, LINK, SYNC]);
    const calls = b.exec.calls.filter(
      (call) => call.args[0] === 'install' || (call.args[0] === 'nx' && call.args[1] === 'sync'),
    );
    expect(calls.map((call) => call.cwd)).toStrictEqual([WORKTREE, WORKTREE, WORKTREE]);
    expect(calls[0]?.env).toMatchObject({ NX_DAEMON: 'false', NX_NO_CLOUD: 'true' });
    expect(calls[0]?.env?.['GH_TOKEN']).toBeUndefined();
    expect(calls.map((call) => call.timeout)).toStrictEqual([300_000, 300_000, 300_000]);
    expect(stagedOf(b)).toStrictEqual([
      [
        'packages/tools/plan-shape/package.json',
        'packages/tools/plan-shape/project.json',
        'tsconfig.json',
      ],
      [LOCKFILE],
    ]);
    expect(committed(b)).toBe(1);
    const jobs = b.queued.filter((job) => job.kind === 'upkeep');
    expect(jobs).toHaveLength(3);
    expect(jobs.every((job) => job.gate === undefined)).toBe(true);
    expect(
      b.queued.filter((job) => job.kind === 'upkeep' && job.label.includes('--offline')),
    ).toHaveLength(2);
  });

  it('[PUP-02] a change with no manifest, project or tsconfig file runs no upkeep command, and a tsconfig change alone runs nx sync and no lockfile step (valid)', async () => {
    const plain = await run({ lines: [' M src/a.ts', '?? src/b.ts'] });
    expect(upkeepCalls(plain)).toStrictEqual([]);
    expect(stagedOf(plain)).toHaveLength(1);
    expect(committed(plain)).toBe(1);
    const sync = await run({ lines: [' M tsconfig.lib.json'] });
    expect(upkeepCalls(sync)).toStrictEqual([SYNC]);
    expect(committed(sync)).toBe(1);
  });

  it('[PUP-03] a failed lockfile step makes no commit, runs no link and no sync, and the follow-up holds the first lines of the pnpm output and the sentence that a new external dependency needs a person (invalid)', async () => {
    const rules: readonly ExecRule[] = [
      { match: ['pnpm', 'install', '--lockfile-only'], output: { code: 1, stderr: PNPM_LINES } },
    ];
    const b = await run({ lines: NEW_PACKAGE }, rules);
    expect(upkeepCalls(b)).toStrictEqual([LOCK_ONLY]);
    expect(committed(b)).toBe(0);
    expect(stagedOf(b)).toHaveLength(1);
    const text = said(b);
    expect(text).toContain(
      'Error:   × installing dependencies | ╰─▶ Failed to resolve left-pad@1.3.0 | help: add it',
    );
    expect(text).toContain(NEEDS_PERSON_TEXT);
    expect(text).toContain(LOCK_ONLY);
  });

  it('[PUP-04] a lockfile command that cannot run gets the same follow-up with the text of the error (exceptional)', async () => {
    const rules: readonly ExecRule[] = [
      { match: ['pnpm', 'install', '--lockfile-only'], error: 'timeout' },
    ];
    const b = await run({ lines: NEW_PACKAGE }, rules);
    expect(committed(b)).toBe(0);
    expect(said(b)).toContain('timeout');
    expect(said(b)).toContain(NEEDS_PERSON_TEXT);
  });

  it('[PUP-05] a link that fails after the lockfile was staged makes no commit and the follow-up names the link command (invalid)', async () => {
    const rules: readonly ExecRule[] = [
      {
        match: ['pnpm', 'install', '--frozen-lockfile'],
        output: { code: 1, stdout: 'link failed' },
      },
    ];
    const b = await run({ lines: NEW_PACKAGE, lock: [` M ${LOCKFILE}`] }, rules);
    expect(upkeepCalls(b)).toStrictEqual([LOCK_ONLY, LINK]);
    expect(committed(b)).toBe(0);
    expect(said(b)).toContain('link failed');
    expect(said(b)).toContain(NEEDS_PERSON_TEXT);
  });

  it('[PUP-06] a failed nx sync makes no commit and the follow-up holds its first lines and no sentence about a person (invalid)', async () => {
    const rules: readonly ExecRule[] = [
      {
        match: ['pnpm', 'nx', 'sync'],
        output: { code: 1, stdout: ' NX   The workspace is out of sync\n\nrun nx sync\n' },
      },
    ];
    const b = await run({ lines: [' M packages/x/project.json'] }, rules);
    expect(upkeepCalls(b)).toStrictEqual([SYNC]);
    expect(committed(b)).toBe(0);
    expect(said(b)).toContain('NX   The workspace is out of sync | run nx sync');
    expect(said(b)).not.toContain(NEEDS_PERSON_TEXT);
  });

  it('[PUP-07] nx sync that changes two tsconfig files and an unrelated file has only the two tsconfig files staged, by path, and never the whole tree (exceptional)', async () => {
    const b = await run({
      lines: [' M packages/x/package.json'],
      sync: [' M packages/x/tsconfig.json', ' M packages/y/tsconfig.lib.json', ' M docs/notes.md'],
    });
    expect(upkeepCalls(b)).toStrictEqual([LOCK_ONLY, SYNC]);
    expect(stagedOf(b).at(-1)).toStrictEqual([
      'packages/x/tsconfig.json',
      'packages/y/tsconfig.lib.json',
    ]);
    expect(
      b.git.calls.some(
        (c) => c.method === 'stagePaths' && JSON.stringify(c.args).includes('notes.md'),
      ),
    ).toBe(false);
    expect(committed(b)).toBe(1);
  });

  it('[PUP-08] a manifest change that leaves the lockfile as it is stages no lockfile and links nothing, and a lockfile that was staged before stays one stage (valid, exceptional)', async () => {
    const same = await run({ lines: [' M packages/x/package.json'] });
    expect(upkeepCalls(same)).toStrictEqual([LOCK_ONLY, SYNC]);
    expect(stagedOf(same)).toHaveLength(1);
    expect(committed(same)).toBe(1);
    const dirty = await run({
      lines: [' M packages/x/package.json', ` M ${LOCKFILE}`],
      lock: [`MM ${LOCKFILE}`],
    });
    expect(upkeepCalls(dirty)).toStrictEqual([LOCK_ONLY, LINK, SYNC]);
    expect(stagedOf(dirty)).toStrictEqual([['packages/x/package.json', LOCKFILE], [LOCKFILE]]);
  });

  it('[PUP-09] a status read that fails after the lockfile step ends the run with director-commit-failed and no commit (exceptional)', async () => {
    const b = await run({ lines: NEW_PACKAGE, failStatusAfter: LOCK_ONLY });
    expect(committed(b)).toBe(0);
    expect(traceOf(b)).toContain('cause: director-commit-failed');
  });

  it('[PUP-10] a failed stage of the lockfile ends the run with director-commit-failed and links nothing (exceptional)', async () => {
    const b = await run({
      lines: NEW_PACKAGE,
      lock: [` M ${LOCKFILE}`],
      failStage: (paths) => paths.includes(LOCKFILE),
    });
    expect(upkeepCalls(b)).toStrictEqual([LOCK_ONLY]);
    expect(committed(b)).toBe(0);
    expect(traceOf(b)).toContain('cause: director-commit-failed');
  });

  it('[PUP-11] the path rules find a package.json of any folder and pnpm-workspace.yaml as manifests, and a tsconfig file of any folder, and no other file (valid, invalid)', () => {
    for (const name of ['package.json', 'packages/x/package.json', 'pnpm-workspace.yaml']) {
      expect(manifestPath(name)).toBe(true);
    }
    for (const name of [
      'package.jsonc',
      'x/pnpm-workspace.yaml',
      'project.json',
      'src/package.ts',
    ]) {
      expect(manifestPath(name)).toBe(false);
    }
    for (const name of ['tsconfig.json', 'a/tsconfig.lib.json', 'a/tsconfig.spec.json']) {
      expect(tsconfigPath(name)).toBe(true);
    }
    for (const name of ['tsconfig.ts', 'a/tsconfig', 'a/my-tsconfig.json', 'package.json']) {
      expect(tsconfigPath(name)).toBe(false);
    }
  });

  it('[PUP-12] the status difference lists only lines that are new or changed, and the output text keeps eight non-empty lines of at most 600 characters (valid, exceptional)', () => {
    const before = [' M a/tsconfig.json', '?? b.ts'];
    const afterLines = [' M a/tsconfig.json', 'MM b/tsconfig.json', '?? b.ts', ' M c.md'];
    expect(changedBy(before, afterLines, tsconfigPath)).toStrictEqual(['b/tsconfig.json']);
    expect(changedBy(before, before, () => true)).toStrictEqual([]);
    expect(changedBy([], [], () => true)).toStrictEqual([]);
    const output = Array.from({ length: 9 }, (_, i) => `line ${String(i)}\n\n`).join('');
    expect(printedLines({ kind: 'ran', output: { code: 1, stdout: output, stderr: '' } })).toBe(
      'line 0 | line 1 | line 2 | line 3 | line 4 | line 5 | line 6 | line 7',
    );
    expect(printedLines({ kind: 'error', text: 'x'.repeat(900) })).toHaveLength(600);
    expect(printedLines({ kind: 'ran', output: { code: 1, stdout: '', stderr: '' } })).toBe('');
  });

  it('[PUP-13] missing metadata gets one fill with the packages of main, one more offline try and the commit', async () => {
    const b = await run(
      {
        lines: MANIFEST,
        lock: [` M ${LOCKFILE}`],
        locks: { head: lockOf('a@1.0.0'), main: MAIN_LOCK, tree: MAIN_LOCK },
      },
      [missingThen([{ code: 1, stderr: NO_META }, { code: 0 }])],
    );
    expect(upkeepCalls(b)).toStrictEqual([LOCK_ONLY, FILL, LOCK_ONLY, LINK, SYNC]);
    expect(committed(b)).toBe(1);
    const fill = b.exec.calls.find((call) => call.args.join(' ') === FILL.slice('pnpm '.length));
    expect(fill?.cwd).toBe('/private/metadata-fill');
    const manifest = await runOp(b.files.runs.read('/private/metadata-fill', 'package.json'));
    expect(JSON.parse(manifest.kind === 'ok' ? (manifest.value ?? '{}') : '{}')).toHaveProperty(
      'optionalDependencies',
      { p0: 'npm:pako@2.1.0', p1: 'npm:a@1.0.0' },
    );
  });

  it('[PUP-14] metadata that is still missing after one fill gives no commit and the sentence about a person', async () => {
    const b = await run({ lines: MANIFEST, locks: SAME_LOCKS }, [
      missingThen([{ code: 1, stderr: NO_META }]),
    ]);
    expect(upkeepCalls(b)).toStrictEqual([LOCK_ONLY, FILL, LOCK_ONLY]);
    expect(committed(b)).toBe(0);
    expect(said(b)).toContain(NEEDS_PERSON_TEXT);
  });

  it('[PUP-15] a failed fill gives the follow-up of the first try', async () => {
    const missing = missingThen([{ code: 1, stderr: NO_META }]);
    const b = await run({ lines: MANIFEST, locks: SAME_LOCKS }, [
      missing,
      { match: ['pnpm', 'install', '--lockfile-only', '--ignore-scripts'], output: { code: 1 } },
    ]);
    const first = await run({ lines: MANIFEST }, [missing]);
    expect(upkeepCalls(b)).toStrictEqual([LOCK_ONLY, FILL]);
    expect(committed(b)).toBe(0);
    expect(said(first)).toContain(NEEDS_PERSON_TEXT);
    expect(said(b)).toBe(said(first));
    const homeless = await run({ lines: MANIFEST, locks: SAME_LOCKS, noPrivate: true }, [missing]);
    expect(upkeepCalls(homeless)).toStrictEqual([LOCK_ONLY]);
    expect(committed(homeless)).toBe(0);
    expect(said(homeless)).toBe(said(first));
  });

  it('[PUP-16] an unlisted version makes no commit, also when the model edited only the lockfile', async () => {
    const locks = { ...SAME_LOCKS, tree: lockOf('evil@1.0.0') };
    const moved = await run({ lines: MANIFEST, lock: [`MM ${LOCKFILE}`], locks });
    expect(upkeepCalls(moved)).toStrictEqual([LOCK_ONLY]);
    expect(committed(moved)).toBe(0);
    expect(said(moved)).toContain('evil@1.0.0');
    expect(said(moved)).toContain(NEEDS_PERSON_TEXT);
    expect(
      moved.git.calls.filter((c) => c.method === 'restoreUnstaged').map((c) => c.args[1]),
    ).toStrictEqual([[LOCKFILE]]);
    const only = await run({ lines: [` M ${LOCKFILE}`], locks });
    expect(upkeepCalls(only)).toStrictEqual([]);
    expect(committed(only)).toBe(0);
    expect(said(only)).toContain('evil@1.0.0');
    const filled = await run({ lines: MANIFEST, lock: [`MM ${LOCKFILE}`], locks }, [
      missingThen([{ code: 1, stderr: NO_META }, { code: 0 }]),
    ]);
    expect(upkeepCalls(filled)).toStrictEqual([LOCK_ONLY, FILL, LOCK_ONLY]);
    expect(committed(filled)).toBe(0);
    expect(said(filled)).toContain('evil@1.0.0');
    expect(said(filled)).toContain(NEEDS_PERSON_TEXT);
  });

  it('[PUP-17] [regression] a package that only the head or only main holds is no new package', async () => {
    const next = lockOf('next@2.0.0');
    for (const locks of [
      { head: next, main: lockOf('a@1.0.0'), tree: next },
      { head: lockOf('a@1.0.0'), main: next, tree: next },
    ]) {
      const b = await run({ lines: MANIFEST, locks });
      expect(committed(b)).toBe(1);
    }
  });

  it('[PUP-18] a failed read of the head alone or of main alone ends with director-commit-failed', async () => {
    for (const failShow of [base, 'origin/main']) {
      const b = await run({ lines: MANIFEST, locks: SAME_LOCKS, failShow });
      expect(committed(b)).toBe(0);
      expect(traceOf(b)).toContain('cause: director-commit-failed');
    }
  });

  it('[PUP-19] an unfit lockfile makes no commit, and the follow-up names the line and asks to undo the edit', async () => {
    const tree = `${SAME_LOCKS.head}  evil@1.0.0: {}\n`;
    const b = await run({ lines: [` M ${LOCKFILE}`], locks: { ...SAME_LOCKS, tree } });
    expect(committed(b)).toBe(0);
    expect(said(b)).toContain('line 6 of pnpm-lock.yaml');
    expect(said(b)).toContain('Undo your edit of pnpm-lock.yaml, or end with outcome blocked.');
  });
});
