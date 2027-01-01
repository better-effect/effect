import { describe, it, expect } from '@rstest/core';
import { ok, err } from '@better-effect/kernel';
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
import { optionProblems } from '../src/options.ts';
import type { JobPassPorts } from '@better-effect/zf-job-contract';

const MAIN = sha(100);
const HEAD = sha(70);
const LIST = { list: 'lint.json', sources: { 'local/': ['rules/{rule}.ts'] } };
const BEFORE = JSON.stringify({ rules: { old: 'warn', 'local/hit': 'error', hidden: 0 } });
const AFTER = JSON.stringify({
  rules: { old: 'error', 'local/hit': 2, parse: 2, 'a b': 1 },
  overrides: [{ rules: { 'local/new': ['warn', {}], hidden: 'off', fresh: 1 } }],
});
function fixture() {
  const state = {
    main: AFTER,
    base: BEFORE,
    proof: 1,
    files: 'src/main.ts',

    steps: 2,
    changes: ['rules/hit.ts'],
    lost: false,
  };
  const other = groupRun(8, 99);
  const rig = waitingKit(waitingSeed([ONE]), {
    runs: [other],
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
  it('[NRC-02] a source change needs a different pull failure, an enabled rule and changed files', async () => {
    const r = fixture();
    r.state.main = BEFORE;
    r.state.changes = [];
    await r.run();
    expect(r.comments()).toHaveLength(0);
    r.state.changes = ['rules/hit.ts'];
    await r.run();
    expect(r.comments()[0]?.body).toContain('Newer on main: `local/hit`.');
  });
  it('[NRC-03] ignores disabled and severity changes, non-ts diffs and a branch at main', async () => {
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
  it('[NLR-01] unknown fork, malformed lists and failed source reads retry on a later pass', async () => {
    for (const patch of [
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
  it('[NRC-04] skips old trusted rule names, ignores strangers and retries failed posts', async () => {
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
  it('[NRC-05] rejects unsafe list paths, empty prefixes and unusable sources', () => {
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

  it('[NRC-06] an updated, closed, retargeted or draft head cannot receive a stale notice', async () => {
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
  it('[NRC-07] owner waits count and a second pull for the same issue gets a separate look', async () => {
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
});
