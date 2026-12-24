import { fakeClock, op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { StateError, serialLock } from '@better-effect/zf-model';
import type { GitError, WorktreeRecord } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { catchUpOf, makeWorktree, readWorktreeFacts, standOnBase } from '../src/worktree.ts';
import {
  DETACHED_STATES,
  nameOf,
  NO_WORKTREE_STATES,
  scratchPlan,
  worktreePlan,
} from '../src/worktree-plan.ts';
import type { WorktreeFacts, WorktreePlan } from '../src/worktree-plan.ts';
import { fakeGit } from '@better-effect/zf-testkit';
import { failureOf, valueOf } from '@better-effect/zf-process-rules/testkit';
import { memoryFolder, recorded, settled } from '@better-effect/zf-state/testkit';

const INSTANCE = 'inst-a';
const ROOT = '/main/.worktrees';
const RUN = 'octo/mbp/mbp-worker-1@20261218T100000Z';
const SHA = 'a'.repeat(40);
const PULL_HEAD = 'd'.repeat(40);

function facts(patch: Partial<WorktreeFacts> = {}): WorktreeFacts {
  return {
    state: 'red',
    issue: 12,
    branch: 'issue-12',
    root: ROOT,
    local: undefined,
    remoteSha: undefined,
    pull: { number: 41, headSha: PULL_HEAD },
    taken: new Set(),
    continued: undefined,
    ...patch,
  };
}

function addOf(plan: WorktreePlan): {
  form: string;
  fastForward: string | undefined;
  catchUp?: string | undefined;
  detached: boolean;
  note: string | undefined;
  name: string;
} {
  if (plan.kind !== 'add')
    return { form: plan.kind, fastForward: undefined, detached: false, note: undefined, name: '' };
  return {
    form: JSON.stringify(plan.add),
    fastForward: plan.fastForward,
    catchUp: plan.catchUp,
    detached: plan.detached,
    note: plan.note,
    name: plan.name,
  };
}

const LOCAL = { sha: 'b'.repeat(40), ownCommits: 0, checkedOutAt: undefined };

describe('worktree: unit tests generated from this BDD description: Given the facts of an item and a fake git, When the base is stood on and the worktree is planned and made, Then the ten rows of worktree.md give their form, fast-forward and note, a taken name gets a suffix, one lock orders the git writes, and a failure keeps what was made, and the pure plan lives in worktree-plan.ts while the git work lives in worktree.ts (ADWT-45)', () => {
  it('[ADWT-01] a clean main clone: fetch, status, stand on the base ref, the sha of it', async () => {
    const git = fakeGit({ remote: { 'origin/main': SHA } });
    const stand = valueOf(
      await run(
        standOnBase(git, {
          mainClone: '/main',
          baseRef: 'origin/main',
          startSha: 'start',
          selfPaths: ['p'],
        }),
      ),
    );
    expect(git.calls.map((call) => call.method)).toStrictEqual([
      'fetch',
      'status',
      'standOn',
      'changedFiles',
    ]);
    expect(git.calls.find((call) => call.method === 'standOn')?.args).toStrictEqual(['start']);
    expect(stand).toStrictEqual({ mainSha: SHA, dirty: [], newerSelf: false });
  });

  it('[ADWT-02] a base ref of the feature branch is stood on, and a red item still gets a new branch from origin/main', async () => {
    const git = fakeGit({
      remote: { 'origin/issue-3562': 'f'.repeat(40), ['e'.repeat(40)]: 'e'.repeat(40) },
    });
    const stand = valueOf(
      await run(
        standOnBase(git, {
          mainClone: '/main',
          baseRef: 'origin/issue-3562',
          startSha: 'e'.repeat(40),
          selfPaths: [],
        }),
      ),
    );
    expect(stand.mainSha).toBe('e'.repeat(40));
    expect(git.calls.find((call) => call.method === 'standOn')?.args).toStrictEqual([
      'e'.repeat(40),
    ]);
    expect(addOf(worktreePlan(facts())).form).toContain('"base":"origin/main"');
  });

  it('[ADWT-03] one changed file of the agent-director itself: newerSelf', async () => {
    const git = fakeGit({ changed: ['packages/x/a.ts'] });
    const stand = valueOf(
      await run(
        standOnBase(git, {
          mainClone: '/main',
          baseRef: 'origin/main',
          startSha: 's',
          selfPaths: ['packages/x'],
        }),
      ),
    );
    expect(stand.newerSelf).toBe(true);
  });

  it('[ADWT-04] row 0: plan, plan review, decide and merge get no worktree', () => {
    for (const state of NO_WORKTREE_STATES)
      expect(worktreePlan(facts({ state })).kind).toBe('none');
  });

  it('[ADWT-05] row 1: a continued worktree is reused', () => {
    const plan = worktreePlan(
      facts({ continued: { path: `${ROOT}/red-12-2`, name: 'red-12-2', branch: 'issue-12' } }),
    );
    expect(plan).toStrictEqual({
      kind: 'reuse',
      name: 'red-12-2',
      path: `${ROOT}/red-12-2`,
      branch: 'issue-12',
    });
  });

  it('[ADWT-06] row 2: a review state is detached at the head of the pull request, with or without a remote branch', () => {
    for (const state of DETACHED_STATES) {
      for (const remoteSha of [SHA, undefined]) {
        const plan = worktreePlan(facts({ state, remoteSha }));
        const out = addOf(plan);
        expect(out.form).toBe(
          JSON.stringify({
            kind: 'detached',
            path: `${ROOT}/${state}-12`,
            commitish: PULL_HEAD,
          }),
        );
        expect(out.detached).toBe(true);
        expect(plan.kind === 'add' ? [plan.fetch, plan.expectHead] : []).toStrictEqual([
          'pull/41/head',
          PULL_HEAD,
        ]);
      }
    }
  });

  it('[ADWT-40] a review state with no pull request or an empty head is refused, never planned on origin/main', () => {
    for (const state of DETACHED_STATES) {
      for (const pull of [undefined, { number: 41, headSha: '' }]) {
        expect(worktreePlan(facts({ state, pull })).kind).toBe('refused');
      }
    }
  });

  it('[ADWT-41] makeWorktree of a refused plan fails with worktree-add-failed and adds nothing', async () => {
    const git = fakeGit();
    const made = valueOf(
      await run(
        makeWorktree(git, serialLock(), {
          plan: worktreePlan(facts({ state: 'code-review', pull: undefined })),
          runId: RUN,
          instance: INSTANCE,
          scratch: false,
          record: () => recorded(),
        }),
      ),
    );
    expect(made.kind === 'failed' ? made.cause : '').toBe('worktree-add-failed');
    expect(git.calls.map((call) => call.method)).toStrictEqual([]);
  });

  it('[ADWT-42] a review worktree: fetch of pull/<n>/head first, then the add, and a head that is not the pull head fails with the record kept', async () => {
    const git = fakeGit({ head: PULL_HEAD });
    const plan = worktreePlan(facts({ state: 'red-review' }));
    const made = valueOf(
      await run(
        makeWorktree(git, serialLock(), {
          plan,
          runId: RUN,
          instance: INSTANCE,
          scratch: false,
          record: () => recorded(),
        }),
      ),
    );
    expect(git.calls.map((call) => call.method).slice(0, 2)).toStrictEqual([
      'fetch',
      'addWorktree',
    ]);
    expect(git.calls[0]?.args).toStrictEqual(['pull/41/head']);
    expect(made.kind === 'made' ? made.baseSha : '').toBe(PULL_HEAD);
    const moved = fakeGit({ head: SHA });
    const wrong = valueOf(
      await run(
        makeWorktree(moved, serialLock(), {
          plan: plan.kind === 'add' ? { ...plan, expectHead: SHA.replaceAll('a', 'e') } : plan,
          runId: RUN,
          instance: INSTANCE,
          scratch: false,
          record: () => recorded(),
        }),
      ),
    );
    expect(wrong.kind === 'failed' ? [wrong.cause, wrong.record?.name] : []).toStrictEqual([
      'worktree-add-failed',
      'red-review-12',
    ]);
  });

  it('[ADWT-43] a failed fetch of the pull head: worktree-add-failed with the git text and no add', async () => {
    const git = fakeGit();
    git.failNext('fetch', "fatal: couldn't find remote ref pull/41/head");
    const made = valueOf(
      await run(
        makeWorktree(git, serialLock(), {
          plan: worktreePlan(facts({ state: 'code-review' })),
          runId: RUN,
          instance: INSTANCE,
          scratch: false,
          record: () => recorded(),
        }),
      ),
    );
    expect(made.kind === 'failed' ? made.cause : '').toBe('worktree-add-failed');
    expect(git.calls.map((call) => call.method)).toStrictEqual(['fetch']);
  });

  it('[ADWT-07] row 3: no local and no remote branch: a new branch from origin/main', () => {
    const out = addOf(worktreePlan(facts()));
    expect(out.form).toBe(
      JSON.stringify({
        kind: 'new-branch',
        path: `${ROOT}/red-12`,
        branch: 'issue-12',
        base: 'origin/main',
      }),
    );
    expect([out.fastForward, out.detached, out.note]).toStrictEqual([undefined, false, undefined]);
  });

  it('[ADWT-08] row 4: no local and a remote branch: the branch', () => {
    expect(addOf(worktreePlan(facts({ remoteSha: SHA }))).form).toBe(
      JSON.stringify({ kind: 'branch', path: `${ROOT}/red-12`, branch: 'issue-12' }),
    );
  });

  it('[ADWT-09] row 5: a local branch checked out elsewhere is detached on origin/<b>, or on origin/main with no remote', () => {
    const local = { ...LOCAL, checkedOutAt: '/other/place' };
    const withRemote = addOf(worktreePlan(facts({ local, remoteSha: SHA })));
    expect(withRemote.form).toContain('origin/issue-12');
    expect(withRemote.note).toBe('issue-12 is checked out in /other/place');
    expect(addOf(worktreePlan(facts({ local }))).form).toContain('origin/main');
  });

  it('[ADWT-10] row 6: own commits and a remote: detached on origin/<b> with the note', () => {
    const out = addOf(worktreePlan(facts({ local: { ...LOCAL, ownCommits: 2 }, remoteSha: SHA })));
    expect(out.form).toContain('origin/issue-12');
    expect(out.note).toBe(`local issue-12 holds 2 commits not on the remote, newest ${LOCAL.sha}`);
  });

  it('[ADWT-11] row 7: own commits and no remote: detached on origin/main with the note', () => {
    const out = addOf(worktreePlan(facts({ local: { ...LOCAL, ownCommits: 1 } })));
    expect(out.form).toContain('origin/main');
    expect(out.note).toBe(
      `local issue-12 holds commits not on main, newest ${LOCAL.sha}; left as it is`,
    );
  });

  it('[ADWT-12] row 8: no own commits and a remote: the branch, then a fast-forward to origin/<b>', () => {
    const out = addOf(worktreePlan(facts({ local: LOCAL, remoteSha: SHA })));
    expect([out.form, out.fastForward, out.detached]).toStrictEqual([
      JSON.stringify({ kind: 'branch', path: `${ROOT}/red-12`, branch: 'issue-12' }),
      'origin/issue-12',
      false,
    ]);
  });

  it('[ADWT-13] row 9: no own commits and no remote: the branch, then a fast-forward to origin/main', () => {
    expect(addOf(worktreePlan(facts({ local: LOCAL }))).fastForward).toBe('origin/main');
  });

  it('[ADWT-13B] a branch that the remote holds catches up with origin/main when it has no work of its own, in rows 4 and 8, and rows without a remote name no catch-up (valid)', () => {
    expect(addOf(worktreePlan(facts({ local: LOCAL, remoteSha: SHA }))).catchUp).toBe(
      'origin/main',
    );
    expect(addOf(worktreePlan(facts({ remoteSha: SHA }))).catchUp).toBe('origin/main');
    expect(addOf(worktreePlan(facts({ local: LOCAL }))).catchUp).toBeUndefined();
    expect(addOf(worktreePlan(facts({}))).catchUp).toBeUndefined();
    expect(
      addOf(
        worktreePlan(
          facts({ local: { ...LOCAL, checkedOutAt: '/main/.worktrees/red-12' }, remoteSha: SHA }),
        ),
      ).catchUp,
    ).toBe('origin/main');
    expect(
      addOf(worktreePlan(facts({ local: { ...LOCAL, checkedOutAt: '/main/.worktrees/red-12' } })))
        .catchUp,
    ).toBeUndefined();
  });

  it('[ADWT-14B] nameOf goes on past the ninth name and gives red-12-10 and red-12-99, and nothing after red-12-99 (valid)', () => {
    const upTo = (last: number): ReadonlySet<string> =>
      new Set([
        'red-12',
        ...Array.from({ length: last - 1 }, (_, at) => `red-12-${String(at + 2)}`),
      ]);
    expect(nameOf('red-12', upTo(9))).toBe('red-12-10');
    expect(nameOf('red-12', upTo(98))).toBe('red-12-99');
    expect(nameOf('red-12', upTo(99))).toBeUndefined();
  });

  it('[ADWT-14] nameOf gives red-12, then red-12-2, then red-12-3', () => {
    expect(nameOf('red-12', new Set())).toBe('red-12');
    expect(nameOf('red-12', new Set(['red-12']))).toBe('red-12-2');
    expect(nameOf('red-12', new Set(['red-12', 'red-12-2']))).toBe('red-12-3');
  });

  it('[ADWT-15] row 3 call order: addWorktree, markWorktree, record, head', async () => {
    const git = fakeGit();
    const order: string[] = [];
    const record = (worktree: WorktreeRecord): Op<void, StateError> => {
      order.push(`record:${worktree.name}`);
      return recorded();
    };
    const made = valueOf(
      await run(
        makeWorktree(git, serialLock(), {
          plan: worktreePlan(facts()),
          runId: RUN,
          instance: INSTANCE,
          scratch: false,
          record,
        }),
      ),
    );
    expect(git.calls.map((call) => call.method)).toStrictEqual([
      'addWorktree',
      'markWorktree',
      'head',
    ]);
    expect(git.calls[1]?.args).toStrictEqual([`${ROOT}/red-12`, RUN, INSTANCE]);
    expect(order).toStrictEqual(['record:red-12']);
    expect(
      made.kind === 'made' ? [made.record.madeByThisRun, made.record.detached, made.baseSha] : [],
    ).toStrictEqual([true, false, SHA]);
  });

  it('[ADWT-16] a reused worktree gets a new mark and madeByThisRun false', async () => {
    const git = fakeGit();
    const plan = worktreePlan(
      facts({ continued: { path: `${ROOT}/red-12-2`, name: 'red-12-2', branch: 'issue-12' } }),
    );
    const made = valueOf(
      await run(
        makeWorktree(git, serialLock(), {
          plan,
          runId: RUN,
          instance: INSTANCE,
          scratch: false,
          record: () => recorded(),
        }),
      ),
    );
    expect(git.calls.map((call) => call.method)).toStrictEqual([
      'markWorktree',
      'operationIn',
      'head',
    ]);
    expect(made.kind === 'made' ? made.record.madeByThisRun : undefined).toBe(false);
  });

  it('[ADWT-17] two makes on one lock: the second add starts after the first ends', async () => {
    const base = fakeGit();
    const events: string[] = [];
    const git: GitPort = {
      ...base,
      addWorktree: (input) =>
        op<{ errors: GitError }>('slow-add')(async (ctx) => {
          events.push(`start ${input.path}`);
          await ctx.sleep(20);
          await ctx.use(base.addWorktree(input));
          events.push(`end ${input.path}`);
        }),
    };
    const lock = serialLock();
    const input = (name: string) => ({
      plan: worktreePlan(facts({ taken: new Set(name === 'a' ? [] : ['red-12']) })),
      runId: RUN,
      instance: INSTANCE,
      scratch: false,
      record: () => recorded(),
    });
    const clock = fakeClock({ now: 0, sleep: 'virtual' });
    const both = Promise.all([
      run(makeWorktree(git, lock, input('a')), {}, { clock }),
      run(makeWorktree(git, lock, input('b')), {}, { clock }),
    ]);
    for (let count = 0; count < 8; count += 1) {
      await clock.advance(0);
      await clock.advance(20);
    }
    await both;
    expect(events).toStrictEqual([
      `start ${ROOT}/red-12`,
      `end ${ROOT}/red-12`,
      `start ${ROOT}/red-12-2`,
      `end ${ROOT}/red-12-2`,
    ]);
  });

  it('[ADWT-18] a scratch plan of plan #7 on the issue branch: plan-7-scratch detached on origin/issue-7', () => {
    const plan = scratchPlan({
      state: 'plan',
      issue: 7,
      branch: 'issue-7',
      base: 'issue-branch',
      taken: new Set(),
      root: ROOT,
    });
    expect(addOf(plan)).toMatchObject({
      name: 'plan-7-scratch',
      form: JSON.stringify({
        kind: 'detached',
        path: `${ROOT}/plan-7-scratch`,
        commitish: 'origin/issue-7',
      }),
    });
    expect(
      addOf(
        scratchPlan({
          state: 'plan',
          issue: 7,
          branch: 'issue-7',
          base: 'origin/main',
          taken: new Set(['plan-7-scratch']),
          root: ROOT,
        }),
      ).name,
    ).toBe('plan-7-scratch-2');
  });

  it('[ADWT-19] all ninety-nine names taken: no-worktree-name and no add', async () => {
    const taken = new Set([
      'red-12',
      ...Array.from({ length: 98 }, (_, at) => `red-12-${String(at + 2)}`),
    ]);
    const git = fakeGit();
    const plan = worktreePlan(facts({ taken }));
    expect(plan.kind).toBe('no-name');
    const made = valueOf(
      await run(
        makeWorktree(git, serialLock(), {
          plan,
          runId: RUN,
          instance: INSTANCE,
          scratch: false,
          record: () => recorded(),
        }),
      ),
    );
    expect(made.kind === 'failed' ? made.cause : '').toBe('no-worktree-name');
    expect(git.calls).toHaveLength(0);
  });

  it('[ADWT-20] a paused mark but a process inside: the worktree is not reused', async () => {
    const path = `${ROOT}/red-12-2`;
    const git = fakeGit({
      worktrees: [{ path, head: SHA, branch: 'issue-12' }],
      processes: { [path]: [{ pid: 9, command: 'node' }] },
    });
    await run(git.markWorktree(path, RUN, INSTANCE));
    const read = valueOf(
      await run(
        readWorktreeFacts(git, memoryFolder(), {
          mainClone: '/main',
          root: ROOT,
          state: 'red',
          issue: 12,
          branch: 'issue-12',
          pull: undefined,
          continues: { runId: RUN, step: 's', head: 'h' },
        }),
      ),
    );
    expect(read.continued).toBeUndefined();
    expect(read.taken.has('red-12-2')).toBe(true);
  });

  it('[ADWT-21] a folder under .worktrees that git does not list is taken, and a free paused one is reused', async () => {
    const path = `${ROOT}/red-12`;
    const git = fakeGit({ worktrees: [{ path, head: SHA, branch: 'issue-12' }] });
    await run(git.markWorktree(path, RUN, INSTANCE));
    const files = memoryFolder({ [`${ROOT}/red-12-3/x`]: 'y' });
    const read = valueOf(
      await run(
        readWorktreeFacts(git, files, {
          mainClone: '/main',
          root: ROOT,
          state: 'red',
          issue: 12,
          branch: 'issue-12',
          pull: undefined,
          continues: { runId: RUN, step: 's', head: 'h' },
        }),
      ),
    );
    expect(read.taken.has('red-12-3')).toBe(true);
    expect(read.continued?.name).toBe('red-12');
  });

  it('[ADWT-44] a branch that the remote holds is fetched before the facts are read, so the local origin ref is not older than ls-remote; no remote branch, no fetch', async () => {
    const input = {
      mainClone: '/main',
      root: ROOT,
      state: 'red',
      issue: 12,
      branch: 'issue-12',
      pull: undefined,
      continues: undefined,
    } as const;
    const held = fakeGit({ remote: { 'issue-12': SHA } });
    valueOf(await run(readWorktreeFacts(held, memoryFolder(), input)));
    const methods = held.calls.map((call) => call.method);
    expect(methods.indexOf('remoteHead')).toBeLessThan(methods.indexOf('fetch'));
    expect(methods.indexOf('fetch')).toBeLessThan(methods.indexOf('localBranch'));
    expect(held.calls.find((call) => call.method === 'fetch')?.args).toStrictEqual(['issue-12']);
    const none = fakeGit();
    valueOf(await run(readWorktreeFacts(none, memoryFolder(), input)));
    expect(none.calls.map((call) => call.method)).not.toContain('fetch');
    const broken = fakeGit({ remote: { 'issue-12': SHA } });
    broken.failNext('fetch', 'fatal: unable to access origin');
    const failure = failureOf(
      await run(readWorktreeFacts(broken, memoryFolder(), { ...input, waitsMs: [] })),
    );
    expect(failure.message).toBe('fake fetch failed');
  });

  it('[ADWT-22] a dirty main clone: no standOn, the old head and the lines', async () => {
    const git = fakeGit({ status: [' M a.ts'], head: 'f'.repeat(40) });
    const stand = valueOf(
      await run(
        standOnBase(git, {
          mainClone: '/main',
          baseRef: 'origin/main',
          startSha: 's',
          selfPaths: [],
        }),
      ),
    );
    expect(git.calls.map((call) => call.method)).not.toContain('standOn');
    expect(stand).toMatchObject({ mainSha: 'f'.repeat(40), dirty: [' M a.ts'] });
  });

  it('[ADWT-23] the add fails with already checked out: the detail holds the git text and nothing is removed', async () => {
    const git = fakeGit();
    git.failNext('addWorktree', 'fatal: already checked out');
    const made = valueOf(
      await run(
        makeWorktree(git, serialLock(), {
          plan: worktreePlan(facts()),
          runId: RUN,
          instance: INSTANCE,
          scratch: false,
          record: () => recorded(),
        }),
      ),
    );
    expect(made.kind === 'failed' ? [made.cause, made.detail, made.record] : []).toStrictEqual([
      'worktree-add-failed',
      'fatal: already checked out',
      undefined,
    ]);
    expect(git.calls.map((call) => call.method)).not.toContain('removeWorktree');
  });

  it('[ADWT-24] the fast-forward fails: worktree-add-failed with the record, written first', async () => {
    const git = fakeGit();
    git.failNext('merge', 'fatal: not a fast-forward');
    const records: string[] = [];
    const plan = worktreePlan(facts({ local: LOCAL, remoteSha: SHA }));
    const made = valueOf(
      await run(
        makeWorktree(git, serialLock(), {
          plan,
          runId: RUN,
          instance: INSTANCE,
          scratch: false,
          record: (worktree) => {
            records.push(worktree.name);
            return recorded();
          },
        }),
      ),
    );
    expect(records).toStrictEqual(['red-12']);
    expect(made.kind === 'failed' ? [made.cause, made.record?.name] : []).toStrictEqual([
      'worktree-add-failed',
      'red-12',
    ]);
  });

  it('[ADWT-24B] a remote branch with no local copy: the worktree is made and then catches up with origin/main by a fast-forward only merge (valid)', async () => {
    const git = fakeGit();
    const plan = worktreePlan(facts({ remoteSha: SHA }));
    const made = valueOf(
      await run(
        makeWorktree(git, serialLock(), {
          plan,
          runId: RUN,
          instance: INSTANCE,
          scratch: false,
          record: () => recorded(),
        }),
      ),
    );
    expect(made.kind).toBe('made');
    expect(
      git.calls.filter((call) => call.method === 'merge').map((call) => call.args),
    ).toStrictEqual([[`${ROOT}/red-12`, 'origin/main', 'ff-only']]);
  });

  it('[ADWT-24C] a branch with work of its own refuses the catch-up, and a catch-up that fails is no failure: the worktree is still made (invalid, exceptional)', async () => {
    const refusing = fakeGit({ merge: 'conflict' });
    const plan = worktreePlan(facts({ remoteSha: SHA }));
    const input = {
      plan,
      runId: RUN,
      instance: INSTANCE,
      scratch: false,
      record: () => recorded(),
    };
    expect(valueOf(await run(makeWorktree(refusing, serialLock(), input))).kind).toBe('made');
    const failing = fakeGit();
    failing.failNext('merge', 'fatal: unable to read tree');
    expect(valueOf(await run(makeWorktree(failing, serialLock(), input))).kind).toBe('made');
  });

  it('[ADWT-24D] a branch that has diverged from origin/main refuses the fast-forward only catch-up: the fast-forward and then the real merge are tried, and when no merge is left in progress the worktree is made and recorded at its own head (invalid)', async () => {
    const git = fakeGit({ merge: 'conflict' });
    const records: string[] = [];
    const made = valueOf(
      await run(
        makeWorktree(git, serialLock(), {
          plan: worktreePlan(facts({ remoteSha: SHA })),
          runId: RUN,
          instance: INSTANCE,
          scratch: false,
          record: (worktree) => {
            records.push(worktree.name);
            return recorded();
          },
        }),
      ),
    );
    expect(git.calls.map((call) => call.method)).toStrictEqual([
      'addWorktree',
      'markWorktree',
      'merge',
      'operationIn',
      'status',
      'merge',
      'operationIn',
      'countCommits',
      'head',
    ]);
    expect(
      git.calls.filter((call) => call.method === 'merge').map((call) => call.args[2]),
    ).toStrictEqual(['ff-only', 'no-commit-no-ff']);
    expect(records).toStrictEqual(['red-12']);
    expect(made.kind === 'made' ? [made.record.name, made.baseSha] : []).toStrictEqual([
      'red-12',
      SHA,
    ]);
  });

  it('[ADWT-24E] a detached add on origin/<b> with a catch-up goes through addWorktree as a detached add and then tries the fast-forward only merge with origin/main (valid)', async () => {
    const git = fakeGit();
    const local = { ...LOCAL, checkedOutAt: '/other/place' };
    const plan = worktreePlan(facts({ local, remoteSha: SHA }));
    expect(addOf(plan).catchUp).toBe('origin/main');
    const made = valueOf(
      await run(
        makeWorktree(git, serialLock(), {
          plan,
          runId: RUN,
          instance: INSTANCE,
          scratch: false,
          record: () => recorded(),
        }),
      ),
    );
    expect(git.calls.map((call) => call.method)).toStrictEqual([
      'addWorktree',
      'markWorktree',
      'merge',
      'head',
    ]);
    expect(git.calls[0]?.args).toStrictEqual([
      { kind: 'detached', path: `${ROOT}/red-12`, commitish: 'origin/issue-12' },
    ]);
    expect(git.calls[2]?.args).toStrictEqual([`${ROOT}/red-12`, 'origin/main', 'ff-only']);
    expect(made.kind === 'made' ? made.record.detached : undefined).toBe(true);
  });

  it('[ADWT-25] a fetch that fails on every try and a base ref that is not known locally: standOnBase fails with the git error', async () => {
    const git = fakeGit();
    for (const stderr of ['cannot lock ref', 'cannot lock ref', 'cannot lock ref']) {
      git.failNext('fetch', stderr);
    }
    const error = failureOf(
      await run(
        standOnBase(git, {
          mainClone: '/main',
          baseRef: 'origin/main',
          startSha: 's',
          selfPaths: [],
          fetchWaitsMs: [0, 0],
        }),
      ),
    );
    expect(error.stderr).toBe('cannot lock ref');
  });

  it('[ADWT-26] a record that cannot be written fails the make with the state error', async () => {
    const git = fakeGit();
    const error = failureOf(
      await run(
        makeWorktree(git, serialLock(), {
          plan: worktreePlan(facts()),
          runId: RUN,
          instance: INSTANCE,
          scratch: false,
          record: () =>
            settled({
              kind: 'failure',
              error: new StateError({ message: 'no', file: 'f', problems: [] }),
            }),
        }),
      ),
    );
    expect(error.message).toBe('no');
  });

  it('[ADWT-45] worktree.ts and worktree-plan.ts together export the names that worktree.ts exported before the split, each name once, the pure plan in worktree-plan.ts and the git work in worktree.ts (valid)', async () => {
    const planned = Object.keys(await import('../src/worktree-plan.ts')).toSorted();
    const done = Object.keys(await import('../src/worktree.ts')).toSorted();
    expect(planned).toStrictEqual([
      'DETACHED_STATES',
      'MAIN_REF',
      'NAME_SUFFIX_LIMIT',
      'NAME_SUFFIX_PATTERN',
      'NO_WORKTREE_STATES',
      'SCRATCH_SUBFOLDER',
      'nameOf',
      'scratchPlan',
      'scratchRootOf',
      'worktreePlan',
    ]);
    expect(done).toStrictEqual([
      'catchUpOf',
      'makeWorktree',
      'readWorktreeFacts',
      'standOnBase',
      'takenNamesOf',
    ]);
    expect(new Set([...planned, ...done]).size).toBe(planned.length + done.length);
  });

  it('[ADWT-46] a catch-up to main that is refused gives the distance behind main and names the base, for a new and a reused worktree (invalid)', async () => {
    const path = `${ROOT}/red-12`;
    const input = {
      plan: worktreePlan(facts({ remoteSha: SHA })),
      runId: RUN,
      instance: INSTANCE,
      scratch: false,
      record: () => recorded(),
    };
    const refusing = fakeGit({ merge: 'conflict', ranges: { [`${path} HEAD..origin/main`]: 2 } });
    const made = valueOf(await run(makeWorktree(refusing, serialLock(), input)));
    expect(made.kind === 'made' ? [made.behindMain, made.catchUpRefused] : made.kind).toStrictEqual(
      [2, 'origin/main'],
    );
    expect(refusing.calls.map((call) => call.method)).toContain('countCommits');
    const reused = valueOf(
      await run(
        makeWorktree(refusing, serialLock(), {
          ...input,
          plan: { kind: 'reuse', name: 'red-12', path, branch: null, catchUp: 'origin/main' },
        }),
      ),
    );
    expect(
      reused.kind === 'made' ? [reused.behindMain, reused.catchUpRefused] : reused.kind,
    ).toStrictEqual([2, 'origin/main']);
  });

  it('[ADWT-47] a catch-up that passes gives distance 0 and no refusal and counts nothing (valid)', async () => {
    const git = fakeGit();
    const made = valueOf(
      await run(
        makeWorktree(git, serialLock(), {
          plan: worktreePlan(facts({ remoteSha: SHA })),
          runId: RUN,
          instance: INSTANCE,
          scratch: false,
          record: () => recorded(),
        }),
      ),
    );
    expect(made.kind === 'made' ? [made.behindMain, made.catchUpRefused] : made.kind).toStrictEqual(
      [0, undefined],
    );
    expect(git.calls.map((call) => call.method)).not.toContain('countCommits');
  });

  it('[ADWT-48] a catch-up call that fails counts as refused, and a count that fails gives no distance (exceptional)', async () => {
    const git = fakeGit();
    git.failNext('merge', 'fatal: unable to read tree');
    git.failNext('countCommits', 'fatal: bad revision');
    const made = valueOf(
      await run(
        makeWorktree(git, serialLock(), {
          plan: worktreePlan(facts({ remoteSha: SHA })),
          runId: RUN,
          instance: INSTANCE,
          scratch: false,
          record: () => recorded(),
        }),
      ),
    );
    expect(made.kind === 'made' ? [made.behindMain, made.catchUpRefused] : made.kind).toStrictEqual(
      [undefined, 'origin/main'],
    );
  });
  it('[ADWT-116] a fast-forward to origin/main that works gives behind main 0 and no refusal, and no base gives the same (valid)', async () => {
    const git = fakeGit();
    const caught = valueOf(await run(catchUpOf(git, '/main/.worktrees/red-12', 'origin/main')));
    expect(caught).toStrictEqual({ behindMain: 0, catchUpRefused: undefined });
    expect(git.calls.map((call) => call.method)).toStrictEqual(['merge']);
    const plain = valueOf(await run(catchUpOf(git, '/main/.worktrees/red-12', undefined)));
    expect(plain).toStrictEqual({ behindMain: 0, catchUpRefused: undefined });
    expect(git.calls).toHaveLength(1);
  });

  it('[ADWT-117] a refused fast-forward gives the refusal and the count of commits behind (invalid)', async () => {
    const git = fakeGit({ merge: 'conflict', commits: 4 });
    const caught = valueOf(await run(catchUpOf(git, '/main/.worktrees/red-12', 'origin/main')));
    expect(caught).toStrictEqual({ behindMain: 4, catchUpRefused: 'origin/main' });
  });

  it('[ADWT-118] a merge that fails and a count that fails give behind main undefined with the refusal (exceptional)', async () => {
    const git = fakeGit();
    git.failNext('merge', 'cannot merge');
    git.failNext('countCommits', 'cannot count');
    const caught = valueOf(await run(catchUpOf(git, '/main/.worktrees/red-12', 'origin/main')));
    expect(caught).toStrictEqual({ behindMain: undefined, catchUpRefused: 'origin/main' });
  });

  it('[ADWT-119] a network error of the remote head or of the branch fetch is tried again after a wait, and the facts are the same as with no error (valid)', async () => {
    const input = {
      mainClone: '/main',
      root: ROOT,
      state: 'red',
      issue: 12,
      branch: 'issue-12',
      pull: undefined,
      continues: undefined,
      waitsMs: [0, 0],
    } as const;
    const blip = fakeGit({ remote: { 'issue-12': SHA } });
    blip.failNext('remoteHead', 'fatal: unable to access origin');
    blip.failNext('fetch', 'fatal: Could not resolve host');
    const read = valueOf(await run(readWorktreeFacts(blip, memoryFolder(), input)));
    expect(read.remoteSha).toBe(SHA);
    const calls = blip.calls.map((call) => call.method);
    expect(calls.filter((method) => method === 'remoteHead')).toHaveLength(2);
    expect(calls.filter((method) => method === 'fetch')).toHaveLength(2);
  });

  it('[ADWT-120] a remote head that fails on every try fails the facts with the last git error, after the waits, and reads nothing else (invalid)', async () => {
    const input = {
      mainClone: '/main',
      root: ROOT,
      state: 'red',
      issue: 12,
      branch: 'issue-12',
      pull: undefined,
      continues: undefined,
      waitsMs: [0, 0],
    } as const;
    const down = fakeGit({ remote: { 'issue-12': SHA } });
    for (const stderr of ['a', 'b', 'c']) down.failNext('remoteHead', stderr);
    const failure = failureOf(await run(readWorktreeFacts(down, memoryFolder(), input)));
    expect(failure).toMatchObject({ stderr: 'c' });
    const calls = down.calls.map((call) => call.method);
    expect(calls.filter((method) => method === 'remoteHead')).toHaveLength(3);
    expect(calls).not.toContain('fetch');
    expect(calls).not.toContain('localBranch');
  });

  it('[ADWT-121] a fetch of the pull head that fails with a network error is tried again, and one that names a missing remote ref is not (valid, invalid)', async () => {
    const make = async (stderr: string): Promise<readonly string[]> => {
      const git = fakeGit();
      git.failNext('fetch', stderr);
      const made = valueOf(
        await run(
          makeWorktree(git, serialLock(), {
            plan: worktreePlan(facts({ state: 'code-review' })),
            runId: RUN,
            instance: INSTANCE,
            scratch: false,
            record: () => recorded(),
            waitsMs: [0],
          }),
        ),
      );
      return git.calls.map((call) => call.method).slice(0, made.kind === 'none' ? 0 : 3);
    };
    expect(await make('fatal: unable to access origin')).toStrictEqual([
      'fetch',
      'fetch',
      'addWorktree',
    ]);
    expect(await make("fatal: couldn't find remote ref pull/41/head")).toStrictEqual(['fetch']);
  });

  it('[ADWT-122] a name-matching worktree with the mark of another run is not scanned for processes, and the one with the mark of the run is (valid)', async () => {
    const other = `${ROOT}/red-12`;
    const own = `${ROOT}/red-12-2`;
    const git = fakeGit({
      worktrees: [
        { path: other, head: SHA, branch: 'issue-12' },
        { path: own, head: SHA, branch: 'issue-12' },
      ],
    });
    await run(git.markWorktree(other, 'other/run@1', INSTANCE));
    await run(git.markWorktree(own, RUN, INSTANCE));
    const read = valueOf(
      await run(
        readWorktreeFacts(git, memoryFolder(), {
          mainClone: '/main',
          root: ROOT,
          state: 'red',
          issue: 12,
          branch: 'issue-12',
          pull: undefined,
          continues: { runId: RUN, step: 's', head: 'h' },
          waitsMs: [],
        }),
      ),
    );
    expect(read.continued?.name).toBe('red-12-2');
    const scanned = git.calls.filter((call) => call.method === 'processesIn');
    expect(scanned.map((call) => call.args[0])).toStrictEqual([own]);
  });

  it('[ADWT-123] [regression] a continued worktree that an earlier run left in a merge is made with the open merge and its unmerged paths, and no merge is started (exceptional)', async () => {
    const path = `${ROOT}/green-12`;
    const git = fakeGit({ operation: 'MERGE_HEAD', status: ['UU src/a.ts'] });
    const plan = worktreePlan(facts({ continued: { path, name: 'green-12', branch: 'issue-12' } }));
    const made = valueOf(
      await run(
        makeWorktree(git, serialLock(), {
          plan,
          runId: RUN,
          instance: INSTANCE,
          scratch: false,
          record: () => recorded(),
        }),
      ),
    );
    expect(made.kind === 'made' ? made.merged : undefined).toStrictEqual({
      base: 'unknown',
      state: 'open',
      conflicts: ['src/a.ts'],
      earlier: true,
    });
    expect(git.calls.map((call) => call.method)).not.toContain('merge');
  });

  it('[ADWT-124] [regression] a worktree that is made with forwardOnly tries the fast-forward to origin/main and starts no merge and commits nothing, and without forwardOnly the director merges and commits as before (boundary, valid)', async () => {
    for (const forwardOnly of [true, false]) {
      const git = fakeGit({ mergeLeaves: 'MERGE_HEAD', commits: 2 });
      git.failNext('merge', 'fatal: Not possible to fast-forward, aborting.');
      const made = valueOf(
        await run(
          makeWorktree(git, serialLock(), {
            plan: worktreePlan(facts({ remoteSha: SHA })),
            runId: RUN,
            instance: INSTANCE,
            scratch: false,
            record: () => recorded(),
            forwardOnly,
          }),
        ),
      );
      expect(made.kind === 'made' ? made.behindMain : undefined).toBe(forwardOnly ? 2 : 0);
      expect(
        git.calls.filter((call) => call.method === 'merge').map((call) => call.args[2]),
      ).toStrictEqual(forwardOnly ? ['ff-only'] : ['ff-only', 'no-commit-no-ff']);
      expect(git.calls.some((call) => call.method === 'commitStaged')).toBe(!forwardOnly);
    }
  });
});
