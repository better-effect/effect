import { describe, expect, it } from '@rstest/core';
import { err, run } from '@better-effect/kernel';
import { cancellation } from '@better-effect/kernel/internal';
import { StateError } from '@better-effect/zf-model';
import { fakeGit, SAMPLE_TIME } from '@better-effect/zf-testkit';
import { prCareJob } from '../src/job.ts';
import {
  WRITTEN,
  commentOf,
  factsOfRow,
  passOf,
  rig,
  summaryText,
  writesOf,
} from './support/rig.ts';
import type { IssueSeed, PullSeed, Rig, Seed } from './support/rig.ts';

const pullFor = (issue: number): PullSeed => ({
  number: issue * 10,
  body: `Closes #${String(issue)}`,
});

const bare = (issue: number, patch: Partial<IssueSeed> = {}): IssueSeed => ({
  number: issue,
  labels: [],
  ...patch,
});

const one = (patch: Partial<IssueSeed> = {}, seed: Partial<Seed> = {}): Rig =>
  rig({ pulls: [pullFor(7)], issues: [bare(7, patch)], ...seed });

const adopted = (r: Rig): readonly unknown[] =>
  writesOf(r, 'addLabel').map((write) => write.args[0]);

const marker = (issue: number): readonly unknown[] => [
  issue,
  `ADOPTED PR #${String(issue * 10)}\n${WRITTEN}`,
];

const RULED = [
  '> The owner builds this issue through his desk (order of 27 Dec 2026, DL-597). Workers of the runner do not take it into plan. They may review its PR.',
  '> A person builds this issue: the owner, through his desk.',
].join('\n');

describe('the adoption of an issue: unit tests generated from this BDD description: Given a PR whose open issue has no stage, When a pass runs, Then the job takes it into plan only when nothing on the issue is left to read, and else leaves it to a person and lists it', () => {
  it('adopts only catalog-valid new work and preserves the pre-rollout path', async () => {
    const labels = ['type:fix', 'from:person', 'scope:one', 'priority:P2'];
    const catalog = labels
      .map(
        (name) =>
          `| ${name} | triage | 123abc | Test | ${name.startsWith('scope:') ? 'one/' : '-'} |`,
      )
      .join('\n');
    const r = rig({
      pulls: [pullFor(7), pullFor(8), pullFor(9)],
      issues: [
        bare(7, { labels }),
        bare(8, { labels: ['priority:P2'] }),
        bare(9, { fresh: { createdAt: '2019-01-01T00:00:00Z' } }),
      ],
    });
    const setup = {
      ...r.ports.setup,
      config: {
        ...r.ports.setup.config,
        labelsFile: 'labels.md',
        jobOptions: { triage: { classifyFrom: '2020-01-01T00:00:00Z' } },
      },
    };
    const source = fakeGit({ files: { 'origin/main:labels.md': catalog } });
    await passOf({
      ...r,
      ports: { ...r.ports, setup, git: { ...r.git, showFile: source.showFile } },
    });
    expect(adopted(r)).toStrictEqual([7, 9]);
  });
  it('[PCL-07] an issue with no stage, no comment and no such word gets the marker and then the label, once (valid)', async () => {
    const r = one();
    const plan = await passOf(r);
    expect(writesOf(r)).toStrictEqual([
      { method: 'postComment', args: marker(7) },
      { method: 'addLabel', args: [7, 'stage:plan'] },
    ]);
    expect(summaryText(plan)).toContain('1 adopted');
    expect(r.log.events.filter((event) => event.event === 'pr-care-conflict')).toStrictEqual([]);
    const both = rig({
      pulls: [{ number: 70, body: 'Fixes #7' }, pullFor(9)],
      issues: [bare(7), bare(9)],
    });
    expect(summaryText(await passOf(both))).toContain('1 linked, 1 adopted');
    r.board.issues = r.board.issues.map((issue) => ({ ...issue, labels: ['stage:plan'] }));
    const second = await passOf(r);
    expect(writesOf(r)).toHaveLength(2);
    expect(summaryText(second)).not.toContain('adopted');
  });

  it('[PCL-06] the issue of #5260 is not adopted, by its text and by its label (invalid)', async () => {
    const r = rig({
      pulls: [pullFor(7), pullFor(8), pullFor(9)],
      issues: [bare(7, { body: RULED }), bare(8, { labels: ['kind:person-built'] }), bare(9)],
    });
    const plan = await passOf(r);
    expect(adopted(r)).toStrictEqual([9]);
    expect(summaryText(plan)).toContain(', 1 adopted,');
    expect(factsOfRow(plan, 70)).toStrictEqual(['for-a-person']);
    expect(factsOfRow(plan, 80)).toStrictEqual(['for-a-person']);
  });

  it('[PCL-19] a fork, an untrusted author, a process PR, a sync PR and a PR with no base put nothing on the issue, also when only the fresh read shows it (invalid, exceptional)', async () => {
    const guarded: readonly Partial<PullSeed>[] = [
      { fork: true },
      { stranger: true },
      { stranger: true, fresh: { trusted: true } },
      { files: ['ai-sdlc/tasks/a.md'] },
      { branch: 'sync/specs' },
      { base: null },
      { base: 'next' },
      { fresh: { headRepository: 'other/fork' } },
      { fresh: { trusted: false } },
      { fresh: { headSha: 'e'.repeat(40) } },
      { fresh: { branch: 'sync/specs' } },
      { fresh: { state: 'closed' } },
      { fresh: { body: 'Closes #99' } },
    ];
    for (const change of guarded) {
      const r = rig({ pulls: [{ ...pullFor(7), ...change }], issues: [bare(7)] });
      await passOf(r);
      expect(writesOf(r)).toStrictEqual([]);
    }
    const free = one();
    await passOf(free);
    expect(adopted(free)).toStrictEqual([7]);
  });

  it('[PCL-20] a title or a body with a word that names a person or holds the work keeps the issue for a person (invalid)', async () => {
    const texts: readonly Partial<IssueSeed>[] = [
      { body: 'A person builds it by hand.' },
      { body: 'This issue is person-built.' },
      { body: 'The desk does this one.' },
      { body: 'I do it myself.' },
      { title: 'A list for the owner' },
      { body: 'HUMANS decide.' },
      { body: 'Two owners.' },
      { body: 'A manual step.' },
      { body: 'Valorkin builds this one.' },
      { body: 'Do not start this.' },
      { body: 'Not yet.' },
      { body: 'It is on hold.' },
      { body: 'Change it by hand.' },
      { body: 'Ask two persons.' },
      { body: 'Both desks.' },
      { body: 'Read the manuals.' },
    ];
    const issues = texts.map((patch, at) => bare(at + 1, patch));
    const r = rig({
      pulls: [...issues.map((issue) => pullFor(issue.number)), pullFor(90)],
      issues: [
        ...issues,
        bare(90, { body: 'The handler reads the manifest of an inhuman desktop app.' }),
      ],
    });
    const plan = await passOf(r);
    expect(adopted(r)).toStrictEqual([90]);
    for (const issue of issues) {
      expect(factsOfRow(plan, issue.number * 10)).toStrictEqual(['for-a-person']);
    }
    expect(summaryText(plan)).toContain(`${String(texts.length)} for a person`);
  });

  it('[PCL-22] one trusted comment of any kind keeps the issue for a person, and a comment of a stranger does not (invalid, valid)', async () => {
    const said = [
      'ok',
      'CLAIM stage=plan worker=w model=m lease-until=2020-01-01T00:00:00Z step=a head=none run=w@20200101T000000Z',
      'PLAN READY round=1 planner=cloud/p model=claude-opus-5-6',
      'ADOPTED PR #999',
      'ADOPTED PR #701',
      'ADOPTED PR #70 stop',
    ];
    for (const body of said) {
      const r = one({}, { comments: { 7: [commentOf(body)] } });
      const plan = await passOf(r);
      expect(writesOf(r)).toStrictEqual([]);
      expect(factsOfRow(plan, 70)).toStrictEqual(['for-a-person']);
    }
    const stranger = one({}, { comments: { 7: [commentOf('stop', false)] } });
    await passOf(stranger);
    expect(adopted(stranger)).toStrictEqual([7]);
  });

  it('[PCL-08] an event, an epic, a decision, a waiting or blocked issue and an issue with two PRs are not adopted (invalid)', async () => {
    const kinds = ['epic', 'kind:tracking', 'kind:decision', 'wait:owner', 'blocked'];
    for (const label of kinds) {
      const r = one({ labels: [label] });
      const plan = await passOf(r);
      expect(writesOf(r)).toStrictEqual([]);
      expect(factsOfRow(plan, 70)).toContain('for-a-person');
    }
    const blocker = (open: boolean) => ({ 7: [{ number: 3, open, labels: [] }] });
    const blocked = one({}, { blockers: blocker(true) });
    const blockedPlan = await passOf(blocked);
    expect(factsOfRow(blockedPlan, 70)).toStrictEqual(['for-a-person']);
    expect(summaryText(blockedPlan)).toContain('1 for a person');
    expect(writesOf(blocked)).toStrictEqual([]);
    const twice = rig({
      pulls: [
        { ...pullFor(7), branch: 'issue-7' },
        { number: 71, body: 'Closes #7' },
      ],
      issues: [bare(7)],
    });
    await passOf(twice);
    expect(writesOf(twice)).toStrictEqual([]);
    const done = one({}, { blockers: blocker(false) });
    await passOf(done);
    expect(adopted(done)).toStrictEqual([7]);
  });

  it('[PCL-09] after a cut behind the marker the next pass adds the label and posts nothing (exceptional)', async () => {
    const r = one();
    r.tracker.failNext('addLabel', 'outage');
    const cut = await passOf(r);
    expect(r.tracker.labelsOf(7)).toStrictEqual([]);
    expect(factsOfRow(cut, 70)).toContain('not-read');
    await passOf(r);
    expect(writesOf(r, 'postComment')).toHaveLength(1);
    expect(r.tracker.labelsOf(7)).toStrictEqual(['stage:plan']);
  });

  it('[PCL-10] comments that cannot be read give no adoption (exceptional)', async () => {
    const r = one();
    r.tracker.failNext('comments', 'outage');
    const plan = await passOf(r);
    expect(writesOf(r)).toStrictEqual([]);
    expect(factsOfRow(plan, 70)).toStrictEqual(['not-read']);
    await passOf(r);
    expect(adopted(r)).toStrictEqual([7]);
  });

  it('[PCL-11] a change in the fresh read stops the adoption, and a stage label that comes before the label of the job is logged and nothing is removed (exceptional)', async () => {
    const changed: readonly IssueSeed[] = [
      bare(7, { fresh: { labels: ['stage:red'] } }),
      bare(7, { fresh: { labels: ['wait:owner'] } }),
      bare(7, { fresh: { state: 'closed' } }),
      bare(7, { fresh: { body: 'The owner builds this.' } }),
      bare(7, { fresh: { title: 'For the desk' } }),
    ];
    for (const issue of changed) {
      const r = rig({ pulls: [pullFor(7)], issues: [issue] });
      await passOf(r);
      expect(writesOf(r)).toStrictEqual([]);
    }
    const r = one();
    r.tracker.before('addLabel', () => {
      r.tracker.setLabels(7, ['stage:red']);
    });
    await passOf(r);
    expect(r.tracker.labelsOf(7)).toStrictEqual(['stage:red', 'stage:plan']);
    expect(writesOf(r, 'removeLabel')).toStrictEqual([]);
    const logged = r.log.events.filter((event) => event.event === 'pr-care-conflict');
    expect(logged.map((event) => event.issue)).toStrictEqual([7]);
  });

  it('[PCL-23] an abort during a read of the adoption ends the pass with no write (exceptional)', async () => {
    const stop = cancellation();
    const r = one();
    r.tracker.before('dependencies', () => {
      stop.abort();
    });
    const done = await run(prCareJob.prepare(r.ports, r.pass), {}, { signal: stop.signal });
    expect(done.kind).not.toBe('ok');
    expect(writesOf(r)).toStrictEqual([]);
  });

  it('[PCL-24] a stage label that a person takes off does not come back, in each later pass (invalid)', async () => {
    const r = one();
    await passOf(r);
    r.tracker.setLabels(7, []);
    for (const plan of [await passOf(r), await passOf(r)]) {
      expect(factsOfRow(plan, 70)).toStrictEqual(['for-a-person']);
    }
    expect(writesOf(r)).toHaveLength(2);
    expect(r.stored.value).toStrictEqual({ version: 1, labelled: [70] });
    const old = Array.from({ length: 200 }, (_, at) => 1000 + at);
    const full = one();
    full.stored.value = { version: 1, labelled: [...old, '70'] };
    await passOf(full);
    expect(full.stored.value).toStrictEqual({ version: 1, labelled: [...old.slice(1), 70] });
  });

  it('[PCL-25] a marker with no note gets its label for 1 hour and not later, a marker of a stranger counts for nothing, and a store of another form counts as empty (valid, invalid)', async () => {
    const markerOf = (age: number) =>
      commentOf('ADOPTED PR #70', true, new Date(SAMPLE_TIME - age).toISOString());
    for (const [age, count] of [
      [3_600_000, 1],
      [3_600_001, 0],
    ] as const) {
      const r = one({}, { comments: { 7: [markerOf(age)] } });
      const plan = await passOf(r);
      expect(adopted(r)).toHaveLength(count);
      expect(writesOf(r, 'postComment')).toStrictEqual([]);
      expect(factsOfRow(plan, 70)).toStrictEqual(count === 1 ? [] : ['for-a-person']);
    }
    const old = commentOf('ADOPTED PR #70', false, new Date(0).toISOString());
    const stranger = one({}, { comments: { 7: [old] } });
    await passOf(stranger);
    expect(adopted(stranger)).toStrictEqual([7]);
    for (const stored of ['x', { version: 0, labelled: [70] }, { version: 1, labelled: ['70'] }]) {
      const r = one({}, { comments: { 7: [markerOf(0)] } });
      r.stored.value = stored;
      await passOf(r);
      expect(adopted(r)).toStrictEqual([7]);
    }
  });
});

describe('P3 adoption', () => {
  const parked = { labels: ['priority:P3'] };
  function withDependent(closed: boolean): Rig {
    return rig({
      pulls: [pullFor(7)],
      issues: [bare(7, parked), bare(8, { closed })],
      blockers: { 8: [{ number: 7, labels: parked.labels, open: true }] },
    });
  }
  it('leaves a newly parked issue untouched, even when the board priority was P2', async () => {
    const r = one({ labels: ['priority:P2'], fresh: parked });
    await passOf(r);
    expect(writesOf(r)).toEqual([]);
  });
  it('keeps the issue parked if only closed issues depend on it', async () => {
    const r = withDependent(true);
    await passOf(r);
    expect(writesOf(r)).toEqual([]);
  });
  it('makes no writes on a failed reverse read and adopts when the dependent is confirmed open', async () => {
    const r = withDependent(false);
    r.tracker.failNext('dependents', 'outage');
    await passOf(r);
    expect(writesOf(r)).toEqual([]);
    await passOf(r);
    expect(writesOf(r)).toEqual([
      { method: 'postComment', args: marker(7) },
      { method: 'addLabel', args: [7, 'stage:plan'] },
    ]);
  });
});

describe('recovery after adoption', () => {
  it('[PCL-31] [regression] a failed follow-up read or store write still counts the applied stage (exceptional)', async () => {
    const after = one();
    after.tracker.before('addLabel', () => {
      after.tracker.failNext('issue', 'outage');
    });
    const record = one();
    const failure = new StateError({ message: 'lost', file: 'adoptions', problems: [] });
    const store = { ...record.ports.store, write: () => async () => Promise.resolve(err(failure)) };
    const plans = [
      await passOf(after),
      await passOf({ ...record, ports: { ...record.ports, store } }),
    ];
    expect(adopted(after)).toStrictEqual([7]);
    expect(adopted(record)).toStrictEqual([7]);
    for (const plan of plans) {
      expect(summaryText(plan)).toContain('1 adopted');
      expect(summaryText(plan)).not.toContain('not read');
    }
  });
});
