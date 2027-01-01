import { describe, expect, it } from '@rstest/core';
import { ok, run } from '@better-effect/kernel';
import { boardIssue, jobPortsKit } from '@better-effect/zf-job-contract/testkit';
import { DAY_MS } from '@better-effect/zf-model';
import { otherTraceOf } from '@better-effect/zf-model/trace-ids';
import { SAMPLE_ISO, SAMPLE_TIME, sampleIssue } from '@better-effect/zf-testkit';
import { prepare } from '../src/index.ts';

const REMOVED = 'c'.repeat(40);
const TITLE = 'oldWidget returns the first value';
const PATCH = [
  `commit ${REMOVED}`,
  '--- a/lib/src/widgets.ts',
  '+++ b/lib/src/widgets.ts',
  '-export function oldWidget() {',
].join('\n');
const TEST = `lib/test/widget.spec.ts:32:it('${TITLE}', () => {`;
const KEY = otherTraceOf(
  'test-care',
  JSON.stringify(['lib/test/widget.spec.ts', TITLE, 'oldWidget', REMOVED]),
).traceID;

function timing(days: number, ms: number, gate = 'build') {
  return { at: SAMPLE_TIME - days * DAY_MS, gate, ms, run: String(days) };
}

function rig(
  lines = '',
  rights = ['report-test-care', 'file-test-care'],
  extra: readonly string[] = [],
) {
  const kit = jobPortsKit({
    job: 'test-care',
    issues: [
      sampleIssue({ number: 7 }),
      ...extra.map((body, i) => sampleIssue({ number: 20 + i, labels: ['scope:test'], body })),
    ],
    options: { tracking: 7, slowPercent: 25, openLimit: 2 },
    rights,
  });
  const samples = [timing(13, 100), timing(6, 100)];
  const ports = {
    ...kit.ports,
    gateTimes: () => async () => Promise.resolve(ok({ samples, unread: false })),
    git: {
      ...kit.ports.git,
      revParse: () => async () => Promise.resolve(ok('d'.repeat(40))),
      testHistory: () => async () => Promise.resolve(ok({ patch: PATCH, lines })),
    },
  };
  const review = (trusted: boolean, key = KEY) => {
    kit.tracker.addComment(7, {
      id: 5,
      url: 'url',
      author: 'octo',
      createdAt: SAMPLE_ISO,
      updatedAt: SAMPLE_ISO,
      body: `TEST CARE REVIEW\nFile ${key} | The test still names the deleted function`,
      trusted,
    });
  };
  const files = () => kit.tracker.calls.filter((call) => call.method === 'fileIssue');
  return { kit, samples, ports, review, files, pass: async () => run(prepare(ports, kit.pass)) };
}

describe('test and run maintenance', () => {
  it('[TC-01] compares medians over adjacent weeks, excludes old samples and reports each hit (valid)', async () => {
    const r = rig();
    r.samples.splice(
      0,
      2,
      timing(15, 10000),
      timing(13, 100),
      timing(5, 125),
      timing(2, 10000),
      timing(1, 124),
      timing(12, 40, 'test'),
      timing(6, 60, 'test'),
    );
    const result = await r.pass();
    expect(result).toMatchObject({ kind: 'ok', value: { kind: 'ask-model' } });
    expect(JSON.stringify(result)).toContain('build: 125 ms vs 100 ms');
    expect(JSON.stringify(result)).toContain('test: 60 ms vs 40 ms');
    expect(r.files()).toHaveLength(0);
  });
  it('[TC-02] a quiet pass posts one summary of the last complete week even on retry (valid)', async () => {
    const r = rig();
    r.samples.push(timing(10, 200, 'test'), timing(17, 250, 'test'));
    for (const attempt of [1, 2]) {
      expect(await r.pass(), String(attempt)).toMatchObject({
        kind: 'ok',
        value: { kind: 'done' },
      });
    }
    const posts = r.kit.tracker.calls.filter((call) => call.method === 'postComment');
    expect(posts).toHaveLength(1);
    expect(JSON.stringify(posts)).toContain('TEST CARE WEEK 2026-12-07');
    expect(JSON.stringify(posts)).toContain('test: 200 ms vs 250 ms');
  });
  it('[TC-03] unreadable timings are explicit and a moved symbol does not trigger a review (exceptional)', async () => {
    const r = rig(`${TEST}\nlib/src/new.ts:4:export const oldWidget =`);
    const ports = { ...r.kit.ports, git: r.ports.git };
    const result = await run(prepare(ports, r.kit.pass));
    expect(result).toMatchObject({
      kind: 'ok',
      value: { kind: 'done' },
    });
    expect(JSON.stringify(result)).toContain('not read');
    expect(JSON.stringify(result)).not.toContain('nothing found');
  });
  it('[TC-04] only a trusted review of a current finding can file the proof once (valid)', async () => {
    const r = rig(TEST);
    r.review(false);
    const result = await r.pass();
    expect(result).toMatchObject({ kind: 'ok', value: { kind: 'ask-model' } });
    expect(JSON.stringify(result)).toContain(KEY);
    expect(r.files()).toHaveLength(0);
    r.review(true);
    await r.pass();
    expect(r.files()).toHaveLength(1);
    const proof = JSON.stringify(r.files());
    for (const line of [TITLE, REMOVED, 'lib/src/widgets.ts', 'lib/test/widget.spec.ts:32', KEY])
      expect(proof).toContain(line);
    r.kit.board.issues = [boardIssue(8, [], { body: `TEST CARE FINDING ${KEY}` })];
    expect(await r.pass()).toMatchObject({ kind: 'ok', value: { kind: 'done' } });
    expect(r.files()).toHaveLength(1);
  });
  it('[TC-05] no rights allow no publication, and a full allowance prevents new filings (invalid)', async () => {
    const open = ['a', 'b'].map((letter) => `TEST CARE FINDING ${letter.repeat(32)}`);
    for (const r of [rig(TEST, []), rig(TEST, undefined, open)]) {
      r.review(true);
      expect(await r.pass()).toMatchObject({ kind: 'ok', value: { kind: 'done' } });
      expect(r.files()).toHaveLength(0);
    }
  });

  it('[TC-06] an identifier left only inside the test ID is not a finding (valid)', async () => {
    const r = rig(TEST.replace(TITLE, '[B-oldWidget-01] newWidget returns the first value'));
    expect(await r.pass()).toMatchObject({ kind: 'ok', value: { kind: 'done' } });
  });
  it('[TC-07] a filed issue is remembered even while the board is stale (exceptional)', async () => {
    const r = rig(TEST);
    r.review(true);
    await r.pass();
    await r.pass();
    expect(r.files()).toHaveLength(1);
  });
  it('[TC-08] overlapping rotations retain the baseline without duplicating samples (valid)', async () => {
    const r = rig();
    await r.pass();
    r.samples.splice(0, 1, timing(2, 300));
    const result = await r.pass();
    expect(JSON.stringify(result)).toContain('build: 200 ms vs 100 ms');
    expect(JSON.stringify(result)).toContain('n=2/1');
  });

  it('[TC-09] only production declarations keep a removed name alive', async () => {
    const local = rig(`${TEST}\nlib/test/widget.spec.ts:1:const oldWidget = 1`);
    expect(await local.pass()).toMatchObject({ kind: 'ok', value: { kind: 'ask-model' } });
    const moved = rig(`${TEST}\nlib/src/widget.ts:1:export abstract class oldWidget {}`);
    expect(await moved.pass()).toMatchObject({ kind: 'ok', value: { kind: 'done' } });
  });
  it('[TC-10] a lost receipt and stale board cannot duplicate a filing', async () => {
    const r = rig(TEST);
    await r.pass();
    r.review(true);
    r.kit.tracker.failNext('postComment', 'outage');
    expect((await r.pass()).kind).not.toBe('ok');
    expect(r.files()).toHaveLength(1);
    expect(await r.pass()).toMatchObject({ kind: 'ok', value: { kind: 'done' } });
    expect(r.files()).toHaveLength(1);
  });
  it('[TC-11] a gate missing from a newer week is still reported', async () => {
    const r = rig();
    r.samples.push(timing(13, 305, 'lint'), timing(17, 290, 'types'));
    const result = await r.pass();
    expect(JSON.stringify(result)).toContain('Some runner times were not read');
    expect(JSON.stringify(result)).toContain('types: not read vs 290 ms');
    expect(JSON.stringify(r.kit.tracker.calls)).toContain('types: not read vs 290 ms');
  });

  it('[TC-12] examples in issue bodies cannot consume the allowance', async () => {
    const example = [
      'Example',
      '~~~',
      `TEST CARE FINDING ${KEY}`,
      'TEST CARE FINDING slow-gate',
      '~~~',
    ].join('\n');
    const r = rig(TEST, undefined, [example]);
    r.kit.board.issues = [boardIssue(20, ['scope:test'], { body: example })];
    r.review(true);
    await r.pass();
    expect(r.files()).toHaveLength(1);
  });
  it('[TC-13] a slowdown reviewed on Sunday still files on Monday if it persists', async () => {
    const r = rig();
    r.samples.splice(0, 2, timing(8, 100), timing(1, 175));
    const passAt = async (days: number) =>
      run(prepare(r.ports, { ...r.kit.pass, startedAt: SAMPLE_TIME + days * DAY_MS }));
    const sunday = await passAt(2);
    expect(sunday).toMatchObject({ kind: 'ok', value: { kind: 'ask-model' } });
    const key = /"key":"([a-f0-9]{32})"/u.exec(JSON.stringify(sunday))?.[1];
    expect(key).toBeDefined();
    r.review(true, key);
    expect(await passAt(3)).toMatchObject({ kind: 'ok', value: { kind: 'done' } });
    expect(r.files()).toHaveLength(1);
  });

  it('[TC-14] a later slowdown after recovery needs its own review in the same week', async () => {
    const r = rig();
    r.samples.splice(0, 2, timing(8, 100), timing(0, 175));
    const passAt = async (days: number) =>
      run(prepare(r.ports, { ...r.kit.pass, startedAt: SAMPLE_TIME + days * DAY_MS }));
    const first = await passAt(3);
    const key = /"key":"([a-f0-9]{32})"/u.exec(JSON.stringify(first))?.[1];
    expect(key).toBeDefined();
    r.review(true, key);
    r.samples.push(timing(-3.1, 100), timing(-3.2, 100));
    expect(await passAt(4)).toMatchObject({ kind: 'ok', value: { kind: 'done' } });
    r.samples.push(...[4.1, 4.2, 4.3, 4.4].map((d) => timing(-d, 250)));
    const later = await passAt(5);
    expect(later).toMatchObject({ kind: 'ok', value: { kind: 'ask-model' } });
    expect(JSON.stringify(later)).not.toContain(String(key));
    expect(r.files()).toHaveLength(0);
  });
});
