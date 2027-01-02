import { describe, expect, it } from '@rstest/core';
import { DAY_MS } from '@better-effect/zf-model';
import { SAMPLE_TIME } from '@better-effect/zf-testkit';
import {
  commentOf,
  factsOfRow,
  headOf,
  passOf,
  rig,
  summaryText,
  writesOf,
} from './support/rig.ts';
import type { IssueSeed, PullSeed, Rig, Seed } from './support/rig.ts';

const pullFor = (issue: number, patch: Partial<PullSeed> = {}): PullSeed => ({
  number: issue * 10,
  body: `Closes #${String(issue)}`,
  behind: 51,
  ...patch,
});

const green = (issue: number, patch: Partial<IssueSeed> = {}): IssueSeed => ({
  number: issue,
  labels: ['stage:green'],
  ...patch,
});

const updated = (r: Rig): readonly unknown[] =>
  writesOf(r, 'updateBranch').map((write) => write.args[0]);

const beside = (
  pull: Partial<PullSeed>,
  issue: Partial<IssueSeed> = {},
  seed: Partial<Seed> = {},
): Rig =>
  rig({ pulls: [pullFor(7, pull), pullFor(8)], issues: [green(7, issue), green(8)], ...seed });

describe('the update of a branch in green: unit tests generated from this BDD description: Given a PR in green that is far behind main, When a pass runs, Then the job updates its branch, at most once in 24 hours for one PR and at most twice in one pass, and never where a person, a worker or a guard holds it', () => {
  it('[PCL-12] 51 commits behind gives one update and 50 give none (valid, invalid)', async () => {
    const r = beside({ behind: 50 });
    const plan = await passOf(r);
    expect(updated(r)).toStrictEqual([80]);
    expect(summaryText(plan)).toContain('1 updated');
    expect(summaryText(plan)).not.toContain('not read');
    const counted = r.git.calls.filter((call) => call.method === 'countCommits');
    expect(counted.map((call) => call.args)).toContainEqual([
      r.ports.setup.mainClone,
      `${headOf(80)}..origin/main`,
    ]);
  });

  it('[PCL-13] a commit with two parents in the last 24 hours stops the update, and a normal commit does not (invalid, valid)', async () => {
    const merge = 'a'.repeat(40);
    const plain = 'b'.repeat(40);
    const r = beside(
      { commits: [plain, merge] },
      {},
      { parents: { [merge]: [plain, plain], [plain]: [merge] } },
    );
    await passOf(r);
    expect(updated(r)).toStrictEqual([80]);
    const listed = r.git.calls.filter((call) => call.method === 'listCommits');
    expect(listed.map((call) => call.args)).toContainEqual([
      r.ports.setup.mainClone,
      {
        include: headOf(70),
        exclude: ['origin/main'],
        noMerges: false,
        since: new Date(SAMPLE_TIME - DAY_MS).toISOString(),
      },
    ]);
    const own = beside({ commits: [plain] }, {}, { parents: { [plain]: [merge] } });
    await passOf(own);
    expect(updated(own)).toStrictEqual([70, 80]);
  });

  it('[PCL-14] three PRs give two updates, and the next pass gives the third (valid)', async () => {
    const r = rig({
      pulls: [pullFor(7), pullFor(8), pullFor(9)],
      issues: [green(7), green(8), green(9)],
    });
    await passOf(r);
    expect(updated(r)).toStrictEqual([70, 80]);
    r.board.pulls = r.board.pulls.map((pull) =>
      pull.number === 90 ? pull : { ...pull, headSha: 'd'.repeat(40) },
    );
    await passOf(r);
    expect(updated(r)).toStrictEqual([70, 80, 90]);
  });

  it('[PCL-15] plan, plan review, red, red review, code review and merge give no update (invalid)', async () => {
    for (const stage of ['plan', 'plan-review', 'red', 'red-review', 'code-review', 'merge']) {
      const r = beside({}, { labels: [`stage:${stage}`] });
      await passOf(r);
      expect(updated(r)).toStrictEqual([80]);
    }
  });

  it('[PCL-16] a conflict, a claim ref, a live claim, an open question, wait:owner, a moved head and a guard stop the update (invalid, exceptional)', async () => {
    const until = new Date(SAMPLE_TIME + 600_000).toISOString();
    const claim = `CLAIM stage=green worker=w model=m lease-until=${until} step=a head=none run=w@20261221T100000Z`;
    const pulls: readonly Partial<PullSeed>[] = [
      { conflict: true },
      { fork: true },
      { stranger: true },
      { branch: 'sync/specs' },
      { base: 'next' },
      { remote: 'e'.repeat(40) },
      { fresh: { headSha: 'e'.repeat(40) } },
      { fresh: { state: 'merged' } },
      { fresh: { trusted: false } },
    ];
    for (const change of pulls) {
      const r = beside(change);
      await passOf(r);
      expect(updated(r)).toStrictEqual([80]);
    }
    const held: readonly Partial<Seed>[] = [
      { refs: ['claim/green-7'] },
      { comments: { 7: [commentOf(claim)] } },
      { comments: { 7: [commentOf('QUESTION')] } },
    ];
    for (const seed of held) {
      const r = beside({}, {}, seed);
      await passOf(r);
      expect(updated(r)).toStrictEqual([80]);
    }
    const issues: readonly Partial<IssueSeed>[] = [
      { labels: ['stage:green', 'wait:owner'] },
      { fresh: { labels: ['stage:code-review'] } },
      { fresh: { labels: ['stage:green', 'wait:owner'] } },
      { fresh: { labels: ['stage:green', 'stage:red'] } },
      { fresh: { state: 'closed' } },
    ];
    for (const issue of issues) {
      const r = beside({}, issue);
      await passOf(r);
      expect(updated(r)).toStrictEqual([80]);
    }
    const process = rig({
      pulls: [pullFor(7, { files: ['AGENTS.md'] })],
      issues: [green(7)],
    });
    await passOf(process);
    expect(updated(process)).toStrictEqual([]);
  });

  it('[PCL-17] a lost answer of the update gets no second call in the pass, and the call counts for the limit (exceptional)', async () => {
    const r = rig({
      pulls: [pullFor(7), pullFor(8), pullFor(9)],
      issues: [green(7), green(8), green(9)],
    });
    r.tracker.failNext('updateBranch', 'outage', { applied: true });
    const plan = await passOf(r);
    expect(updated(r)).toStrictEqual([70, 80]);
    expect(summaryText(plan)).toContain('1 updated');
    const single = rig({ pulls: [pullFor(7)], issues: [green(7)] });
    single.tracker.failNext('updateBranch', 'outage', { applied: true });
    expect(summaryText(await passOf(single))).not.toContain('updated');
    const gone = rig({ pulls: [pullFor(7), pullFor(9)], issues: [green(7), green(9)] });
    gone.tracker.failNext('updateBranch', 'outage', { applied: true });
    let sent = false;
    gone.tracker.before('updateBranch', () => {
      sent = true;
    });
    const git: typeof gone.git = {
      ...gone.git,
      remoteHead: (branch) => gone.git.remoteHead(sent ? 'work-90' : branch),
    };
    const moved = await passOf({ ...gone, git, ports: { ...gone.ports, git } });
    expect(summaryText(moved)).toContain('2 updated');
  });

  it('[PCL-28] an open blocker and a label that keeps the issue for others stop the update, and a closed blocker does not (invalid, valid)', async () => {
    const blocker = (open: boolean) => ({ 7: [{ number: 3, open, labels: [] }] });
    const r = beside({}, {}, { blockers: blocker(true) });
    await passOf(r);
    expect(updated(r)).toStrictEqual([80]);
    const done = beside({}, {}, { blockers: blocker(false) });
    await passOf(done);
    expect(updated(done)).toStrictEqual([70, 80]);
    for (const label of ['blocked', 'kind:person-built']) {
      const labels = ['stage:green', label];
      for (const issue of [{ labels }, { fresh: { labels } }]) {
        const kept = beside({}, issue);
        await passOf(kept);
        expect(updated(kept)).toStrictEqual([80]);
      }
    }
  });

  it('[PCL-29] a read that fails for one PR is counted and does not stop the next one (exceptional)', async () => {
    const r = beside({});
    r.tracker.failNext('dependencies', 'outage');
    const plan = await passOf(r);
    expect(updated(r)).toStrictEqual([80]);
    expect(factsOfRow(plan, 70)).toStrictEqual(['not-read']);
    expect(summaryText(plan)).toContain('1 updated, 1 not read');
    for (const method of ['comments', 'mergeCheck'] as const) {
      const unread = beside({});
      if (method === 'comments') unread.tracker.failNext(method, 'outage');
      else unread.git.failNext(method, 'fatal: bad object');
      await passOf(unread);
      expect(updated(unread)).toStrictEqual([80]);
    }
  });

  it('[PCL-30] no second update runs after mayGoOn turns false (exceptional)', async () => {
    const r = beside({});
    let asked = 0;
    const mayGoOn = (): boolean => {
      asked += 1;
      return asked <= 3;
    };
    await passOf(r, { ...r.pass, mayGoOn });
    expect(updated(r)).toStrictEqual([70]);
  });
});

describe('lost answers when bringing branches up to date', () => {
  it('[PCL-32] [regression] an update whose result cannot be read consumes one of the two attempts (exceptional)', async () => {
    const r = rig({
      pulls: [pullFor(7), pullFor(8), pullFor(9)],
      issues: [green(7), green(8), green(9)],
    });
    r.tracker.failNext('updateBranch', 'outage', { applied: true });
    let sent = false;
    r.tracker.before('updateBranch', () => {
      if (!sent) r.git.failNext('remoteHead', 'fatal: lost');
      sent = true;
    });
    const plan = await passOf(r);
    expect(updated(r)).toStrictEqual([70, 80]);
    expect(summaryText(plan)).toContain('1 updated, 1 not read');
  });
});
