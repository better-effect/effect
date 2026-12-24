import { describe, expect, it } from '@rstest/core';
import { err, ok } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { GitError } from '@better-effect/zf-model';
import type { ExecRule } from '@better-effect/zf-testkit';
import { SAMPLE_ISSUE, SAMPLE_MAIN_CLONE } from '@better-effect/zf-testkit';
import { FORMATTED_COMMITS_TEXT, MAX_EDIT_PATHS } from '../src/proposal-edit.ts';
import { FORMAT_ARGS, FORMAT_BIN } from '../src/proposal-format.ts';
import {
  finishBench,
  GREEN_HANDOFF,
  GREEN_READY_BODIES,
  prepareFiles,
  runFinish,
} from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const BASE = 'b'.repeat(40);
const AFTER = 'c'.repeat(40);
const FROZEN = 'f'.repeat(40);
const CHANGE = { base: BASE, message: 'Edit the parser' };
const PATCH =
  'diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1 @@\n-old\n+new\n';
const PATCHED = 'src/a.ts';
const VERIFIED = { base: BASE, head: BASE, digest: 'd', verified: true };
const MANY: readonly string[] = Object.freeze(
  Array.from({ length: MAX_EDIT_PATHS + 1 }, (_, at) => `src/f${String(at)}.ts`),
);
const BIN = `${SAMPLE_MAIN_CLONE}/${FORMAT_BIN}`;
const RESUMED = {
  name: 'resumed-worktree.md',
  path: '/run/inputs/resumed-worktree.md',
  what: 'w',
};
const RULES: readonly ExecRule[] = [
  { match: ['node', BIN] },
  { match: ['git', 'rev-list'] },
  { match: ['node', 'clean-room'], output: { stdout: 'clean-room: 0 shared lines' } },
  {
    match: ['pnpm', 'preflight'],
    output: {
      stdout: ['build-lint', 'affected', 'repository', 'no-stubs']
        .map((step) => `${step}  1.0s  ok`)
        .join('\n'),
    },
  },
  { match: ['pnpm', 'nx'] },
];

interface Case {
  readonly state?: 'red' | 'green';
  readonly edited?: readonly string[];
  readonly own?: readonly string[];
  readonly red?: readonly string[];
  readonly unformatted?: readonly string[];
  readonly handoff?: boolean;
  readonly resumed?: boolean;
  readonly unread?: 'HEAD' | 'frozen';
  readonly patch?: boolean;
  readonly unreadStatus?: boolean;
  readonly verified?: boolean;
}

const UNREAD = new GitError({ message: 'bad object', args: [], stderr: '' });

interface Bed {
  readonly bench: FinishBench;
  readonly formatted: () => readonly string[];
  readonly staged: string[];
}

function seedOf(c: Case): FinishSeed {
  const order = {
    workflow: { name: 'Features', expedited: false },
    ...(c.resumed === true ? { inputs: [RESUMED] } : {}),
  };
  const base = { state: c.state ?? 'green', orderPatch: order, rules: RULES } as const;
  return c.handoff === true
    ? {
        ...base,
        effects: GREEN_HANDOFF,
        result: { outcome: 'handed-off', releaseReason: 'handoff' },
        ...(c.verified === true ? { run: { proposal: VERIFIED } } : {}),
        git: { head: BASE, status: [] },
      }
    : {
        ...base,
        effects: [],
        noReleaseReason: true,
        result: { outcome: 'needs-input' },
        git: { head: BASE, status: (c.edited ?? []).map((file) => ` M ${file}`) },
      };
}

function namesIn(c: Case, range: string): Result<string, GitError> {
  const side = range.endsWith('HEAD') ? 'HEAD' : 'frozen';
  if (c.unread === side) return err(UNREAD);
  return ok(((side === 'HEAD' ? c.own : c.red) ?? []).join('\n'));
}

async function bed(c: Case): Promise<Bed> {
  const seed = seedOf(c);
  const base = finishBench(seed);
  const facts = { ...base.input.order.facts, frozenSha: c.red === undefined ? null : FROZEN };
  const change = c.patch === true ? { ...CHANGE, patch: PATCH } : CHANGE;
  const extra = c.handoff === true ? { verification: 'checked' } : { change };
  await prepareFiles(
    base,
    {
      ...seed,
      orderPatch: { ...seed.orderPatch, facts },
      resultText: JSON.stringify({ ...base.input.result, ...extra }),
    },
    GREEN_READY_BODIES,
  );
  const staged: string[] = [];
  const { git, exec } = base.deps;
  const formatted = (): readonly string[] =>
    base.exec.calls
      .filter((call) => call.args[0] === BIN)
      .flatMap((call) => call.args.slice(1 + FORMAT_ARGS.length));
  const committed = (): boolean => base.git.calls.some((call) => call.method === 'commitStaged');
  const applied = (): boolean => base.git.calls.some((call) => call.method === 'applyPatch');
  const dirty = (): readonly string[] =>
    committed()
      ? []
      : [
          ...(applied() ? [PATCHED] : []),
          ...(c.edited ?? []),
          ...(c.unformatted ?? []).filter((file) => formatted().includes(`./${file}`)),
        ];
  const bench: FinishBench = {
    ...base,
    deps: {
      ...base.deps,
      exec,
      git: {
        ...git,
        changedPaths: () => async () =>
          Promise.resolve(
            c.unreadStatus === true
              ? err(UNREAD)
              : ok(dirty().map((path) => ({ path, regular: true }))),
          ),
        diff: (_cwd, range) => async () => Promise.resolve(namesIn(c, range)),
        stagePaths: (cwd, paths) => {
          staged.push(...paths);
          return git.stagePaths(cwd, paths);
        },
        status: () => async () => Promise.resolve(ok(dirty().map((file) => ` M ${file}`))),
        head: () => async () => Promise.resolve(ok(committed() ? AFTER : BASE)),
      },
    },
  };
  return { bench, formatted, staged };
}

function said(bench: FinishBench): string {
  return bench.followUps.map((each) => each.lines.join(' ')).join(' | ');
}

function commits(bench: FinishBench): number {
  return bench.git.calls.filter((call) => call.method === 'commitStaged').length;
}

describe('format of the commits that a branch already has: unit tests generated from this BDD description: Given a branch with commits of an earlier run, When a red or a green run changes a file, Then the other changed files of the branch are formatted in the same commit (PFO-01); When a resumed run sends a change over a clean tree, Then the format of its commits is committed, and with nothing to format the head is taken as before (PFO-02); When a run hands off with a push and no change, Then files that the formatter changed give a follow-up in place of a push, and a formatted branch goes on (PFO-03); When a green run has frozen test files, Then no file of the red work is touched (PFO-04), also when git cannot name these files (PFO-05); When the formatter changes more files than a change may hold, Then one commit holds them, after a hand-off too (PFO-06, PFO-07), and the limit still refuses that many files of the model (PFO-08); When a change carries a patch, Then the other files of the branch are formatted in its commit (PFO-09), and a failed read commits the patch alone or stops the run (PFO-10); When a run with a verified commit hands off with a push, Then the push runs and nothing is formatted again (PFO-11)', () => {
  it('[PFO-01] a red run formats the file that it changed and the other files of its branch, and commits both (valid)', async () => {
    const { bench, formatted, staged } = await bed({
      state: 'red',
      edited: ['test/a.spec.ts'],
      own: ['test/a.spec.ts', 'test/b.spec.ts', 'test/c.spec.ts'],
      unformatted: ['test/b.spec.ts'],
    });
    await runFinish(bench);
    expect(formatted()).toStrictEqual(['./test/a.spec.ts', './test/b.spec.ts', './test/c.spec.ts']);
    expect(staged).toStrictEqual(['test/a.spec.ts', 'test/b.spec.ts']);
    expect(commits(bench)).toBe(1);
  });

  it('[PFO-02] a resumed run with a clean tree commits the format of its earlier commits, and commits nothing when they are formatted (valid)', async () => {
    const work = { state: 'red', resumed: true, own: ['test/a.spec.ts'] } as const;
    const open = await bed({ ...work, unformatted: ['test/a.spec.ts'] });
    await runFinish(open.bench);
    expect(open.staged).toStrictEqual(['test/a.spec.ts']);
    expect(commits(open.bench)).toBe(1);
    expect(open.bench.cell.get().slots[0]?.run?.proposal?.head).toBe(AFTER);
    const done = await bed(work);
    await runFinish(done.bench);
    expect(commits(done.bench)).toBe(0);
    expect(done.bench.cell.get().slots[0]?.run?.proposal?.head).toBe(BASE);
  });

  it('[PFO-03] a hand-off with no change over an unformatted commit asks for a change and pushes nothing (invalid)', async () => {
    const open = await bed({ handoff: true, own: ['src/a.ts'], unformatted: ['src/a.ts'] });
    expect(await runFinish(open.bench)).toMatchObject({ kind: 'follow-up' });
    expect(said(open.bench)).toContain(FORMATTED_COMMITS_TEXT);
    expect(open.bench.git.shaPushes).toHaveLength(0);
    const done = await bed({ handoff: true, own: ['src/a.ts'] });
    await runFinish(done.bench);
    expect(done.formatted()).toStrictEqual(['./src/a.ts']);
    expect(said(done.bench)).not.toContain(FORMATTED_COMMITS_TEXT);
  });

  it('[PFO-05] when git cannot name the files of the branch or of the frozen commit, only the changed file is formatted, so no frozen test is touched (exceptional)', async () => {
    for (const unread of ['frozen', 'HEAD'] as const) {
      const { bench, formatted } = await bed({
        edited: ['src/a.ts'],
        own: ['src/a.ts', 'test/frozen.spec.ts'],
        red: ['test/frozen.spec.ts'],
        unread,
      });
      await runFinish(bench);
      expect(formatted()).toStrictEqual(['./src/a.ts']);
      expect(bench.log.events.some((each) => each.event === 'format-own-unread')).toBe(true);
    }
  });

  it('[PFO-04] a green run does not format the files of the frozen red commit, nor a guarded path (invalid, exceptional)', async () => {
    const { bench, formatted } = await bed({
      edited: ['src/a.ts'],
      own: ['src/a.ts', 'src/b.ts', 'test/a.spec.ts', '.github/workflows/ci.yml'],
      red: ['test/a.spec.ts'],
    });
    await runFinish(bench);
    expect(formatted()).toStrictEqual(['./src/a.ts', './src/b.ts']);
    expect(
      bench.tracker.commentsOf(SAMPLE_ISSUE).some((each) => each.body.startsWith('TRACE')),
    ).toBe(false);
  });

  it('[PFO-06] a resumed run commits the format of more than 100 files of its branch in one commit, with no follow-up to restore them (exceptional)', async () => {
    const { bench, staged } = await bed({ resumed: true, own: MANY, unformatted: MANY });
    await runFinish(bench);
    expect(staged).toStrictEqual(MANY);
    expect(commits(bench)).toBe(1);
    expect(said(bench)).not.toContain('Restore');
  });

  it('[PFO-07] a change over the files that a refused hand-off left formatted commits more than 100 of them (exceptional)', async () => {
    const open = await bed({ handoff: true, own: MANY, unformatted: MANY });
    expect(await runFinish(open.bench)).toMatchObject({ kind: 'follow-up' });
    expect(said(open.bench)).toContain('no `patch`');
    expect(commits(open.bench)).toBe(0);
    expect(open.bench.git.shaPushes).toHaveLength(0);
    const next = await bed({ edited: MANY, own: MANY });
    await runFinish(next.bench);
    expect(next.staged).toStrictEqual(MANY);
    expect(commits(next.bench)).toBe(1);
  });

  it('[PFO-08] more than 100 files that the branch did not change before are refused, and 100 with one file of the branch are not (invalid, valid)', async () => {
    const over = await bed({ edited: MANY, own: ['src/own.ts'] });
    expect(await runFinish(over.bench)).toMatchObject({ kind: 'follow-up' });
    expect(said(over.bench)).toContain(`You changed ${String(MANY.length)} files`);
    expect(commits(over.bench)).toBe(0);
    const edge = await bed({ edited: MANY, own: MANY.slice(0, 1) });
    await runFinish(edge.bench);
    expect(commits(edge.bench)).toBe(1);
  });

  it('[PFO-09] a change with a patch formats the other files of the branch in the same commit and leaves the bytes of the patch, and the same result makes no second commit (valid)', async () => {
    const { bench, formatted, staged } = await bed({
      state: 'red',
      patch: true,
      own: [PATCHED, 'test/b.spec.ts', 'test/c.spec.ts'],
      unformatted: ['test/b.spec.ts'],
    });
    await runFinish(bench);
    expect(formatted()).toStrictEqual(['./test/b.spec.ts', './test/c.spec.ts']);
    expect(staged).toStrictEqual(['test/b.spec.ts']);
    expect(commits(bench)).toBe(1);
    const order = bench.git.calls.map((call) => call.method);
    expect(order.indexOf('applyPatch')).toBeLessThan(order.indexOf('stagePaths'));
    expect(order.indexOf('stagePaths')).toBeLessThan(order.indexOf('commitStaged'));
    await runFinish(bench);
    expect(commits(bench)).toBe(1);
    expect(said(bench)).not.toContain('Stale patch');
  });

  it('[PFO-10] a change with a patch touches no frozen file, commits alone when git cannot name the files, and stops the run when the status cannot be read (invalid, exceptional)', async () => {
    const work = {
      patch: true,
      own: [PATCHED, 'test/a.spec.ts'],
      red: ['test/a.spec.ts'],
    } as const;
    for (const unread of [undefined, 'frozen', 'HEAD'] as const) {
      const { bench, formatted, staged } = await bed({
        ...work,
        ...(unread === undefined ? {} : { unread }),
      });
      await runFinish(bench);
      expect(formatted()).toStrictEqual([]);
      expect(staged).toStrictEqual([]);
      expect(commits(bench)).toBe(1);
    }
    const lost = await bed({ patch: true, own: ['src/b.ts'], unreadStatus: true });
    await runFinish(lost.bench);
    expect(commits(lost.bench)).toBe(0);
  });

  it('[PFO-11] [regression] a hand-off after a verified commit pushes and formats nothing, also when the bytes of its patch have no format (valid)', async () => {
    const { bench, formatted } = await bed({
      handoff: true,
      verified: true,
      own: [PATCHED],
      unformatted: [PATCHED],
    });
    await runFinish(bench);
    expect(said(bench)).not.toContain(FORMATTED_COMMITS_TEXT);
    expect(formatted()).toStrictEqual([]);
    expect(bench.git.shaPushes).toHaveLength(1);
  });
});
