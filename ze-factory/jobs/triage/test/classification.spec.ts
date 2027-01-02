import { describe, expect, it } from '@rstest/core';
import { fakeGit, sampleIssue, SAMPLE_TIME } from '@better-effect/zf-testkit';
import {
  boardIssue,
  jobNode,
  jobSlot,
  jobWorld,
  passPortsOf,
  value,
} from '@better-effect/zf-jobs/testkit';
import type { BoardIssue } from '@better-effect/zf-model';
import { triageRig } from './support/triage-kit.ts';
import { triageJob } from '../src/job.ts';

const START = '2026-12-01T00:00:00Z';
const CATALOG = [
  '| type:fix | triage | 123abc | Fix | - |',
  '| type:cleanup | triage | 123abc | Remove | - |',
  '| scope:one | triage | 123abc | One | one/ |',
  '| scope:two | triage | 123abc | Two | two/ |',
  '| priority:P2 | triage | 123abc | Normal | - |',
  '| priority:P3 | triage | 123abc | Parked | - |',
  '| from:person | triage | 123abc | Person | - |',
  '| from:audit | triage | 123abc | Audit | - |',
  '| from:green | triage | 123abc | Green | - |',
  '| from:red-review | triage | 123abc | RED review | - |',
].join('\n');
const PASS = {
  runId: 'octo/mbp/mbp-triage@20261218T100000Z',
  startedAt: SAMPLE_TIME,
  endsAt: '2026-12-18T10:30:00Z',
  mayGoOn: () => true,
};
function rigOf(issues: readonly BoardIssue[], catalog = CATALOG, runnerTakes = true) {
  const world = jobWorld({ issues: issues.map((i) => sampleIssue(i)) });
  const node = jobNode(world, jobSlot('triage'));
  const rig = triageRig(node, {
    director: {
      labelsFile: 'labels.md',
      jobOptions: { triage: { classifyFrom: START } },
      intake: { runnerTakes, skipIdlePass: runnerTakes, readsOnce: runnerTakes },
    },
  });
  rig.sim.board.issues = issues;
  let completed = false;
  const ports = passPortsOf(rig.ports, {
    self: { slot: 'mbp-triage', job: 'triage', agentId: 'octo/mbp/mbp-triage' },
    completed: () => async () => Promise.resolve({ kind: 'ok', value: completed } as const),
  });
  const git = fakeGit({ files: { 'origin/main:labels.md': catalog } });
  return {
    tracker: world.tracker,
    board: rig.sim.board,
    complete: () => {
      completed = true;
    },
    replaceCatalog: async (text: string) =>
      value(
        triageJob.prepare(
          { ...ports, git: fakeGit({ files: { 'origin/main:labels.md': text } }) },
          PASS,
        ),
      ),
    pass: async () => value(triageJob.prepare({ ...ports, git }, PASS)),
  };
}
const BODY = 'Finding: #41/F3\nOrigin: red-review\nFiles: `one/f.ts`, `two/g.ts`';

describe('label classification in triage', () => {
  it('classifies a new finding, parks non-defects and preserves an existing source', async () => {
    const r = rigOf([
      boardIssue(1, ['from:red-review'], {
        title: 'cleanup(one): remove unused fast path',
        body: BODY,
      }),
      boardIssue(2, ['from:green'], { title: 'fix(one): capture failures', body: BODY }),
      boardIssue(3, ['from:person'], { title: 'fix(two): missing error', body: 'Origin: person' }),
    ]);
    expect(await r.pass()).toMatchObject({ kind: 'done' });
    expect(r.tracker.labelsOf(1).toSorted()).toEqual([
      'from:red-review',
      'priority:P3',
      'scope:one',
      'scope:two',
      'type:cleanup',
    ]);
    expect(r.tracker.labelsOf(2).toSorted()).toEqual([
      'from:green',
      'priority:P2',
      'scope:one',
      'scope:two',
      'stage:plan',
      'type:fix',
    ]);
    expect(r.tracker.labelsOf(3).toSorted()).toEqual([
      'from:person',
      'priority:P2',
      'scope:two',
      'stage:plan',
      'type:fix',
    ]);
  });
  it('asks about ambiguous work without guessing test type, provenance or scope', async () => {
    const r = rigOf([
      boardIssue(4, ['priority:P2'], { title: 'test(one): maintain coverage', body: BODY }),
      boardIssue(5, [], { title: 'fix(two): owner unclear' }),
      boardIssue(6, [], { title: 'fix: no paths', body: 'Origin: audit' }),
    ]);
    expect(await r.pass()).toMatchObject({
      kind: 'ask-model',
      inputs: [
        {
          value: {
            deferred: [
              { number: 4, why: 'classification' },
              { number: 5, why: 'classification' },
              { number: 6, why: 'classification' },
            ],
          },
        },
      ],
    });
    expect(r.tracker.labelsOf(4)).toEqual(['priority:P2']);
    expect(r.tracker.labelsOf(5)).toEqual([]);
  });
  it('never applies the new labels retroactively or to records with holds', async () => {
    const r = rigOf([
      boardIssue(7, ['priority:P2'], {
        createdAt: '2026-11-30T23:59:59Z',
        title: 'fix(one): older',
        body: BODY,
      }),
      boardIssue(8, ['wait:owner', 'priority:P2'], { title: 'fix(one): wait', body: BODY }),
    ]);
    await r.pass();
    expect(r.tracker.labelsOf(7)).toEqual(['priority:P2', 'stage:plan']);
    expect(r.tracker.labelsOf(8)).toEqual(['wait:owner', 'priority:P2']);
  });
  it('does not stage on missing catalog, stale read or failed label write', async () => {
    const issue = boardIssue(9, ['priority:P2', 'from:person'], {
      title: 'fix(one): preserve',
      body: BODY,
    });
    const missing = rigOf([issue], '');
    await missing.pass();
    expect(missing.tracker.labelsOf(9)).toEqual(['priority:P2', 'from:person']);
    const stale = rigOf([issue]);
    await value(stale.tracker.addLabel(9, 'wait:owner'));
    await stale.pass();
    expect(stale.tracker.labelsOf(9)).toEqual(['priority:P2', 'from:person', 'wait:owner']);
    const failed = rigOf([issue]);
    failed.tracker.failNext('addLabel', 'outage');
    await failed.pass();
    expect(failed.tracker.labelsOf(9)).toEqual(['priority:P2', 'from:person']);
  });
  it('resumes an interrupted multi-scope issue and skips conflicting priorities', async () => {
    const r = rigOf([
      boardIssue(10, ['from:green', 'type:fix', 'scope:one'], { title: 'fix: resume', body: BODY }),
      boardIssue(11, ['priority:P3', 'priority:P2'], { title: 'fix: conflict', body: BODY }),
    ]);
    expect(await r.pass()).toMatchObject({
      kind: 'ask-model',
      inputs: [{ value: { deferred: [{ number: 11, why: 'classification' }] } }],
    });
    expect(r.tracker.labelsOf(10).toSorted()).toEqual([
      'from:green',
      'priority:P2',
      'scope:one',
      'scope:two',
      'stage:plan',
      'type:fix',
    ]);
    expect(r.tracker.labelsOf(11)).toEqual(['priority:P3', 'priority:P2']);
  });
  it('ignores pasted provenance and example files, and retries unresolved classifications', async () => {
    const r = rigOf([
      boardIssue(12, ['priority:P2'], { title: 'fix(one): source unclear', body: BODY }),
      boardIssue(13, ['from:person'], {
        title: 'fix: no paths',
        body: '```md\nOrigin: audit\nFiles: `two/d.ts`\n```',
      }),
      boardIssue(14, ['from:audit'], {
        title: 'fix(one): example',
        body: '> Files: `two/file.ts`',
      }),
    ]);
    const result = {
      kind: 'ask-model',
      inputs: [
        {
          value: {
            deferred: [
              { number: 12, why: 'classification' },
              { number: 13, why: 'classification' },
            ],
          },
        },
      ],
    };
    expect(await r.pass()).toMatchObject(result);
    expect(await r.pass()).toMatchObject(result);
    expect(r.tracker.labelsOf(12)).toEqual(['priority:P2']);
    expect(r.tracker.labelsOf(13)).toEqual(['from:person']);
    expect(r.tracker.labelsOf(14).toSorted()).toEqual([
      'from:audit',
      'priority:P2',
      'scope:one',
      'stage:plan',
      'type:fix',
    ]);
  });
  it('excludes held, owner-built and conflicting issues from model candidates', async () => {
    const r = rigOf(
      [
        boardIssue(15, ['wait:batch', 'priority:P2']),
        boardIssue(16, ['priority:P2'], { body: 'A person builds this.' }),
        boardIssue(17, ['from:person', 'from:audit', 'priority:P2'], {
          title: 'fix(one): duplicate',
        }),
        boardIssue(18, ['kind:tracking', 'priority:P2']),
      ],
      CATALOG,
      false,
    );
    expect(await r.pass()).toMatchObject({
      kind: 'ask-model',
      inputs: [
        {
          value: {
            candidates: [],
            unprioritized: [],
            deferred: [{ number: 17, why: 'classification' }],
          },
        },
      ],
    });
  });
  it('remembers completed classification until a reply or catalog change and retries interrupted work', async () => {
    const issue = boardIssue(22, ['priority:P2'], {
      title: 'fix(one): unknown provenance',
      comments: 0,
    });
    const r = rigOf([issue]);
    expect(await r.pass()).toMatchObject({ kind: 'ask-model' });
    expect(await r.pass()).toMatchObject({ kind: 'ask-model' });
    r.complete();
    expect(await r.pass()).toMatchObject({ kind: 'done' });
    r.board.issues = [{ ...issue, comments: 1 }];
    expect(await r.pass()).toMatchObject({ kind: 'ask-model' });
    expect(await r.pass()).toMatchObject({ kind: 'done' });
    expect(await r.replaceCatalog(CATALOG.replace('Normal', 'Routine'))).toMatchObject({
      kind: 'ask-model',
    });
  });
  it('leaves references to related decisions or epics for judgment after label validation', async () => {
    const labels = ['type:fix', 'from:person', 'scope:one', 'priority:P2'];
    const r = rigOf([
      boardIssue(23, labels, { body: 'See the decision issue for details.' }),
      boardIssue(24, labels, { body: 'Related work under this epic.' }),
    ]);
    expect(await r.pass()).toMatchObject({
      kind: 'ask-model',
      inputs: [
        {
          value: {
            deferred: [
              { number: 23, why: 'body-says-kind' },
              { number: 24, why: 'body-says-kind' },
            ],
          },
        },
      ],
    });
  });
  it('accepts a UTC rollout time and refuses invalid dates and unknown options', () => {
    expect(triageJob.optionProblems?.({ classifyFrom: START })).toEqual([]);
    expect(triageJob.optionProblems?.({ classifyFrom: '2026-02-31T00:00:00Z' })).toEqual([
      'classifyFrom',
    ]);
    expect(triageJob.optionProblems?.({ from: 'now' })).toEqual(['from']);
  });
});
