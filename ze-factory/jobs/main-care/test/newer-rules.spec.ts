import { SAMPLE_TIME } from '@better-effect/zf-testkit';
import { DAY_MS, isoOf } from '@better-effect/zf-model';
import { lintRulesOf } from '../src/failed-run.ts';
import { describe, it, expect } from '@rstest/core';
import { mainCareJob } from '../src/job.ts';
import { cancellation } from '@better-effect/kernel/internal';
import { ok, err, run } from '@better-effect/kernel';
import {
  approvedPull,
  waitingSeed,
  waitingKit,
  sha,
  commentOf,
  callsOf,
  groupRun,
} from './support/main-care-rig.ts';
import { pass, noGit, ONE } from './support/requeue-rig.ts';
import { optionProblems, optionsOf } from '../src/options.ts';
import type { JobPassPorts } from '@better-effect/zf-job-contract';

const MAIN = sha(100);
const HEAD = sha(70);
const LIST = { list: 'lint.json', sources: { 'local/': ['rules/{rule}.ts'] } };
const BEFORE = JSON.stringify({ rules: { old: 'warn', 'local/hit': 'error', hidden: 0 } });
const AFTER = JSON.stringify({
  rules: { old: 'error', 'local/hit': 2, parse: 2, 'a b': 1 },
  overrides: [{ rules: { 'local/new': ['warn', {}], hidden: 'off', fresh: 1 } }],
});
function fixture(other = groupRun(8, 99), noRuns = false) {
  const state = {
    main: AFTER,
    base: BEFORE,
    proof: 1,
    files: 'src/main.ts',
    steps: 2,
    changes: ['rules/hit.ts'],
    lost: false,
  };

  const world = waitingSeed([ONE]);
  const rig = waitingKit(world, {
    seed: { pulls: [...world.seed.pulls, approvedPull(99)] },
    runs: noRuns ? [] : [other],
    options: { lintRules: LIST },
    logs: {
      8: '##[group]❌ > nx run tools:changed-lint\nsrc/x.ts:3:9 local/hit wrong\n##[endgroup]\nsrc/y.ts:3:1 local/bad no',
    },
  });
  const ranges: string[] = [];
  const paths: string[] = [];
  const git: JobPassPorts['git'] = {
    ...rig.ports.git,
    revParse: (ref) => async () => Promise.resolve(ok(ref === 'origin/main' ? MAIN : ref)),
    countCommits: (_, range) => async () => {
      ranges.push(range);
      return Promise.resolve(ok(range.endsWith(MAIN) ? state.steps : state.proof));
    },
    showFile: (ref, path) => async () => {
      paths.push(`${ref}:${path}`);
      return Promise.resolve(ok(ref === MAIN ? state.main : state.base));
    },
    diff: (_, range, names) => async () => {
      ranges.push(range);
      return Promise.resolve(ok(names ? state.files : ''));
    },
    changedFiles: (fork, main, files) => async () => {
      paths.push(fork, main, ...files);
      return Promise.resolve(state.lost ? err(noGit()) : ok(state.changes));
    },
  };
  const view = { ...rig, ports: { ...rig.ports, git } };
  const comments = () =>
    rig.tracker.commentsOf(70).filter((c) => c.body.startsWith('This branch') && c.trusted);
  return { rig, state, ranges, paths, git, view, comments, run: async () => pass(view) };
}
describe('lint rules added on main', () => {
  it('[NRC-01] reports the union once at a pinned main and reuses stored failed-rule evidence', async () => {
    const r = fixture();
    expect(await r.run()).toContain('named newer lint rules on 1 pull requests');
    expect(r.comments().map((c) => c.body.split('\n')[1])).toStrictEqual([
      'Newer on main: `fresh`, `local/hit`, `local/new`.',
    ]);
    expect(r.paths).toContain('rules/hit.ts');
    expect(r.paths).toContain(`${MAIN}~2:lint.json`);
    expect(r.ranges).toContain(`${HEAD}..${MAIN}~1`);
    expect(r.ranges).toContain(`${MAIN}...${HEAD}`);
    r.state.main = JSON.stringify({ rules: { another: 1 } });
    await r.run();
    expect(r.comments()).toHaveLength(1);
    expect(r.rig.logReads).toStrictEqual([8]);
  });
  it('[NLR-05] a source change needs a different pull failure, an enabled rule and changed files', async () => {
    const r = fixture();
    r.state.main = BEFORE;
    r.state.changes = [];
    await r.run();
    expect(r.comments()).toHaveLength(0);
    r.state.changes = ['rules/hit.ts'];
    await r.run();
    expect(r.comments()[0]?.body).toContain('Newer on main: `local/hit`.');
  });
  it('[NLR-03] ignores disabled and severity changes, non-ts diffs and a branch at main', async () => {
    for (const patch of [
      { main: '{"rules":{"old":"error"}}' },
      { files: 'src/a.tsx\nfoo.ts.md' },
      { steps: 0 },
    ]) {
      const r = fixture();
      Object.assign(r.state, patch);
      await r.run();
      expect(r.comments()).toHaveLength(0);
    }
  });
  it('[NLR-08] unknown fork, malformed lists and failed source reads retry on a later pass', async () => {
    for (const patch of [
      { base: '{"rules":{"old":"warn"},"overrides":null}' },
      { proof: 0 },
      { proof: 2 },
      { main: '{}' },
      { base: '{' },
      { main: '{"rules":{"off":0}}' },
      { lost: true },
    ]) {
      const r = fixture();
      const original = { ...r.state };
      Object.assign(r.state, patch);
      expect(await r.run()).toContain('1 not read for newer lint rules');
      expect(r.comments()).toHaveLength(0);
      Object.assign(r.state, original);
      await r.run();
      expect(r.comments()).toHaveLength(1);
    }
  });
  it('[NRC-28] skips old trusted rule names, ignores strangers and retries failed posts', async () => {
    const r = fixture();
    const line = (head: string) =>
      `This branch is behind lint rules of main at its head ${head}.\nNewer on main: \`fresh\`, \`local/new\`.`;
    r.rig.tracker.addComment(70, commentOf(15, line(sha(69))));
    r.rig.tracker.addComment(70, commentOf(16, line(HEAD), false));
    r.rig.tracker.failNext('postComment', 'outage');
    await r.run();
    await r.run();
    expect(callsOf(r.rig.tracker, 'postComment')).toHaveLength(2);
    expect(r.comments().at(-1)?.body.split('\n')[1]).toBe('Newer on main: `local/hit`.');
  });
  it('[RQO-5277-2] rejects unsafe list paths, empty prefixes and unusable sources', () => {
    expect(optionProblems({ lintRules: LIST })).toStrictEqual([]);
    for (const block of [
      null,
      {},
      { ...LIST, list: '/tmp/x' },
      { ...LIST, list: '../x' },
      { ...LIST, sources: { '': ['x/{rule}'] } },
      { ...LIST, sources: { local: ['../{rule}'] } },
    ]) {
      expect(optionProblems({ lintRules: block })).toContain('lintRules');
    }
  });

  it('[NRC-09] an updated, closed, retargeted or draft head cannot receive a stale notice', async () => {
    for (const patch of [
      { headSha: sha(71) },
      { state: 'closed' },
      { baseBranch: 'other' },
      { draft: true },
      { trusted: false },
    ] as const) {
      const r = fixture();
      const tracker = {
        ...r.view.ports.tracker,
        pull: () => async () =>
          Promise.resolve(ok(approvedPull(70, { body: 'Closes #7', ...patch }))),
      };
      await pass({ ...r.view, ports: { ...r.view.ports, tracker } });
      expect(r.comments()).toHaveLength(0);
    }
  });
  it('[NRC-18] owner waits count and a second pull for the same issue gets a separate look', async () => {
    const r = fixture();
    r.rig.kit.board.issues = r.rig.kit.board.issues.map((i) => ({
      ...i,
      labels: ['stage:merge', 'wait:owner'],
    }));
    r.rig.kit.board.pulls = r.rig.kit.board.pulls.flatMap((p) => [
      p,
      { ...p, number: 71, headSha: sha(71) },
    ]);
    const tracker = {
      ...r.view.ports.tracker,
      pull: (n: number) => async () => Promise.resolve(ok(approvedPull(n, { body: 'Closes #7' }))),
    };
    await pass({ ...r.view, ports: { ...r.view.ports, tracker } });
    expect(
      callsOf(r.rig.tracker, 'postComment').map((args) =>
        Array.isArray(args) ? Number(args[0]) : undefined,
      ),
    ).toStrictEqual([70, 71]);
  });

  it('[NRC-15] only a failure from another PR in the last day counts, including the boundary', async () => {
    for (const [pr, age, count] of [
      [70, 1000, 0],
      [99, DAY_MS + 1000, 0],
      [99, DAY_MS, 1],
    ] as const) {
      const r = fixture(groupRun(8, pr, { startedAt: isoOf(SAMPLE_TIME - age) }));
      r.state.main = BEFORE;
      await r.run();
      expect(r.comments()).toHaveLength(count);
    }
  });
  it('[NRC-27] a new rule needs no failure and the same head after a lost reply gets no second post', async () => {
    const r = fixture(undefined, true);
    r.rig.tracker.failNext('postComment', 'ambiguous-write', { applied: true });
    expect(await r.run()).toContain('1 not read for newer lint rules');
    expect(r.comments()).toHaveLength(1);
    r.rig.kit.stored.value = undefined;
    r.state.main = JSON.stringify({ rules: { other: 2 } });
    await r.run();
    expect(callsOf(r.rig.tracker, 'postComment')).toHaveLength(1);
  });
  it('[NRC-31] a rule appearing in two failed tasks counts only within changed-lint and keeps exact names', () => {
    const log = [
      '##[group]❌ > nx run test:other',
      'a.ts:1:1 local/bad x',
      '##[endgroup]',
      '##[group]❌ > nx run tools:changed-lint',
      'a.ts:2:1 local/one x',
      '2026-12-24T16:58:20.6741963Z ##[group]details',
      'b.ts:3:1 @better-effect/two y',
      '##[endgroup]',
      'c.ts:4:1 parse no',
      'c.ts:5:1 @bad no',
      'c.ts:6:1 local/one x',
      '##[endgroup]',
      'a.ts:9:1 local/last no',
    ];
    expect(lintRulesOf(log.join('\n'))).toStrictEqual(['local/one', '@better-effect/two']);
  });
  it('[NRC-05] ignores forks, drafts, strangers and other stages on the board', async () => {
    for (const patch of [{ sameRepository: false }, { trusted: false }, { draft: true }]) {
      const r = fixture();
      r.rig.kit.board.pulls = r.rig.kit.board.pulls.map((p) => ({ ...p, ...patch }));
      await r.run();
      expect(r.comments()).toHaveLength(0);
    }
    const r = fixture();
    r.rig.kit.board.issues = r.rig.kit.board.issues.map((i) => ({
      ...i,
      labels: ['stage:code-review'],
    }));
    await r.run();
    expect(r.comments()).toHaveLength(0);
  });
  it('[NLR-10] an interrupted lookup posts nothing and an unproved fork never reads a diff', async () => {
    const r = fixture(undefined, true);
    await pass(r.view, () => r.paths.length === 0);
    expect(r.comments()).toHaveLength(0);
    r.state.proof = 0;
    await r.run();
    expect(r.ranges.some((range) => range.includes('...'))).toBe(false);
    r.state.steps = 1;
    r.state.proof = 1;
    await r.run();
    expect(r.comments()).toHaveLength(1);
  });
  it('[NLR-14] a list can disable a rule at the root and enable it in an override', async () => {
    const r = fixture(undefined, true);
    r.state.main = JSON.stringify({
      rules: { old: 2, x: 'allow', z: ['off'], y: 0 },
      overrides: [{}, { rules: { x: 1, old: 'off' } }],
    });
    await r.run();
    expect(r.comments()[0]?.body.split('\n')[1]).toBe('Newer on main: `x`.');
  });

  it('[NRC-08] a fetch failure with unread runs stops all new notices and retries once next pass', async () => {
    const r = fixture();
    let calls = 0;
    const git = {
      ...r.git,
      fetch: () => async () => {
        calls += 1;
        return Promise.resolve(err(noGit()));
      },
    };
    expect(await pass({ ...r.view, ports: { ...r.view.ports, git } })).toContain(
      'newer lint rules not read: no fresh main',
    );
    expect(calls).toBe(1);
    expect(r.comments()).toHaveLength(0);
    await r.run();
    expect(r.comments()).toHaveLength(1);
  });
  it('a stop during the final comment read drops the notice', async () => {
    const r = fixture(undefined, true);
    let active = true;
    r.rig.tracker.before('pull', () => {
      r.rig.tracker.before('comments', () => {
        active = false;
      });
    });
    await pass(r.view, () => active);
    expect(active).toBe(false);
    expect(r.comments()).toHaveLength(0);
  });
  it('subtracts older heads that appear during the last comment read', async () => {
    const r = fixture(undefined, true);
    r.rig.tracker.before('pull', () => {
      r.rig.tracker.before('comments', () => {
        r.rig.tracker.addComment(
          70,
          commentOf(
            21,
            `This branch is behind lint rules of main at its head ${sha(
              60,
            )}.\nNewer on main: \`fresh\`.`,
          ),
        );
      });
    });
    await r.run();
    expect(r.comments().at(-1)?.body.split('\n')[1]).toBe('Newer on main: `local/new`.');
  });
  it('[NRC-33] aborts while reading the pull without posting a notice', async () => {
    const r = fixture(undefined, true);
    const controller = cancellation();
    r.rig.tracker.before('pull', () => {
      controller.abort();
    });
    await run(mainCareJob.prepare(r.view.ports, r.view.pass), {}, { signal: controller.signal });
    expect(controller.signal.aborted).toBe(true);
    expect(r.comments()).toHaveLength(0);
  });
  it('[NLR-02] names each rule family once and drops disabled and removed rules', async () => {
    const r = fixture();
    r.state.main = JSON.stringify({
      rules: {
        '@better-effect/test': 2,
        'jest/test': 1,
        'local/test': 2,
        core: 'warn',
        'local/hit': 0,
      },
      overrides: [{ rules: { core: 'off' } }],
    });
    await r.run();
    expect(r.comments()[0]?.body.split('\n')[1]).toBe(
      'Newer on main: `@better-effect/test`, `core`, `jest/test`, `local/test`.',
    );
  });
  it('[NRC-03] compares every earlier trusted warning when the branch moves', async () => {
    const r = fixture(undefined, true);
    await r.run();
    r.state.main = JSON.stringify({ rules: { extra: 1, fresh: 1, 'local/new': 2 } });
    await r.run();
    expect(callsOf(r.rig.tracker, 'pull')).toHaveLength(1);
    const next = sha(1001);
    r.rig.kit.board.pulls = r.rig.kit.board.pulls.map((p) => ({ ...p, headSha: next }));
    const tracker = {
      ...r.view.ports.tracker,
      pull: () => async () =>
        Promise.resolve(ok(approvedPull(70, { body: 'Closes #7', headSha: next }))),
    };
    const view = { ...r.view, ports: { ...r.view.ports, tracker } };
    await pass(view);
    await pass(view);
    expect(r.comments().map((c) => c.body.split('\n')[1])).toStrictEqual([
      'Newer on main: `fresh`, `local/new`.',
      'Newer on main: `extra`.',
    ]);
  });
  it('[NRC-29] retries after either comment read or either count fails', async () => {
    for (const second of [false, true]) {
      const r = fixture(undefined, true);
      const fail = () => {
        r.rig.tracker.failNext('comments', 'outage');
      };
      if (second) r.rig.tracker.before('pull', fail);
      const gitForRead: JobPassPorts['git'] = {
        ...r.git,
        diff: (...args) => {
          if (!second) fail();
          return r.git.diff(...args);
        },
      };
      expect(await pass({ ...r.view, ports: { ...r.view.ports, git: gitForRead } })).toContain(
        '1 not read for newer lint rules',
      );
      expect(r.comments()).toHaveLength(0);
      await r.run();
      expect(r.comments()).toHaveLength(1);
      const b = fixture(undefined, true);
      const git = {
        ...b.git,
        countCommits: ((cwd, range) =>
          range.endsWith(MAIN) !== second
            ? async () => Promise.resolve(err(noGit()))
            : b.git.countCommits(cwd, range)) satisfies JobPassPorts['git']['countCommits'],
      };
      expect(await pass({ ...b.view, ports: { ...b.view.ports, git } })).toContain(
        '1 not read for newer lint rules',
      );
      expect(b.comments()).toHaveLength(0);
      await b.run();
      expect(b.comments()).toHaveLength(1);
    }
  });
  it('[NRC-26] trusts the other machine on the same head even if it named a different rule', async () => {
    const r = fixture(undefined, true);
    r.rig.tracker.before('pull', () => {
      r.rig.tracker.addComment(
        70,
        commentOf(
          21,
          `This branch is behind lint rules of main at its head ${HEAD}.\nNewer on main: \`other\`.`,
        ),
      );
    });
    await r.run();
    expect(callsOf(r.rig.tracker, 'postComment')).toHaveLength(0);
  });
  it('[NRC-19] retries the same branch once its head is present locally', async () => {
    const r = fixture(undefined, true);
    const git = {
      ...r.git,
      revParse: (ref: string) => async () =>
        Promise.resolve(ok(ref === 'origin/main' ? MAIN : undefined)),
    };
    await pass({ ...r.view, ports: { ...r.view.ports, git } });
    expect(r.comments()).toHaveLength(0);
    await r.run();
    expect(r.comments()).toHaveLength(1);
  });
  it('[RQO-5277-1] preserves a configured list and leaves a missing one disabled', async () => {
    expect(optionsOf({ lintRules: LIST }).lintRules).toStrictEqual(LIST);
    expect(optionsOf({ personMerges: [] }).lintRules).toBeUndefined();
    const r = fixture(undefined, true);
    const ports = {
      ...r.view.ports,
      setup: { ...r.view.ports.setup, options: { personMerges: [] } },
    };
    expect(await pass({ ...r.view, ports })).toContain('no jobOptions.main-care.lintRules');
    expect(r.comments()).toHaveLength(0);
  });
});
