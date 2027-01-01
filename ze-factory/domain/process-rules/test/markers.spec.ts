import { readFileSync } from 'node:fs';
import path from 'node:path';
import { op, run as runOp } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { choose } from '@better-effect/tools-pick';
import type { Comment } from '@better-effect/tools-pick';
import { SKIP_CODES } from '@better-effect/zf-model';
import { describe, expect, it } from '@rstest/core';
import {
  endLine,
  jobLeaseLine,
  parseEndLine,
  parseJobLease,
  parseStartLine,
  startComment,
  startLine,
} from '../src/marker-lines.ts';
import type { StartLineFields } from '../src/marker-lines.ts';
import { SLOT_STATES, parseSlotLines, slotLine } from '../src/start-slots.ts';
import type { SlotLine } from '../src/start-slots.ts';
import {
  claimLine,
  holderOf,
  liveUntilOf,
  markerTextsOf,
  newestOf,
  parseMarker,
  pausedRoundsOf,
  releasedLine,
  sortRef,
  stopOrderOf,
} from '../src/markers.ts';
import { traceText } from '../src/trace-marker.ts';
import type { ParsedMarker } from '../src/markers.ts';
import { noSessionUsage, reportedUsage } from '@better-effect/zf-model';
import type { TrackerComment } from '@better-effect/zf-model';
import { sampleSnapshot, valueOf } from '@better-effect/zf-testkit';
import { itemMarkersOf } from '../src/marker-keys.ts';
import { SAMPLE_RECORD, SAMPLE_STEPS } from '../src/testkit/trace-fixtures.ts';

const NOW = Date.UTC(2026, 11, 18, 10, 0, 0);
const AGENT = 'octo/mbp/mbp-worker-1';
const RUN_A = `${AGENT}@20261218T094000Z`;
const RUN_B = `${AGENT}@20261218T095000Z`;
const LIVE = '2026-12-18T10:30:00Z';
const PAST = '2026-12-18T09:30:00Z';

const claim = (stage: string, run: string, leaseUntil: string): string =>
  claimLine({
    stage,
    worker: AGENT,
    model: 'claude-sonnet-5-5',
    leaseUntil,
    step: 'work',
    head: undefined,
    run,
  });

const released = (
  stage: string,
  run: string | undefined,
  reason: 'blocked' | 'done' | 'lease-expired' = 'done',
): string => releasedLine({ stage, worker: AGENT, leaseUntil: 'none', reason, run });

function parsed(rows: readonly (readonly [number, string, string])[]): readonly ParsedMarker[] {
  return rows.flatMap(([id, createdAt, body]) => {
    const marker = parseMarker({ id, createdAt, body, trusted: true });
    return marker === undefined ? [] : [marker];
  });
}

const LEASE = 30 * 60_000;
const AT = '2026-12-18T09:40:00Z';
const LATER = '2026-12-18T09:50:00Z';

function resolved<A>(value: A): Op<A> {
  return op('resolved')(async () => Promise.resolve(value));
}

async function pickedWith(
  comments: readonly Comment[],
  blocked = false,
): Promise<readonly number[]> {
  const issue = {
    number: 1,
    title: 'issue 1',
    labels: ['stage:red'],
    createdAt: '2026-12-01',
    body: '',
    blockedBy: blocked ? 1 : 0,
    blocking: 0,
  };
  const picks = valueOf(
    await runOp(
      choose(
        { issues: [issue], pulls: [], claimRefs: new Set<string>(), now: NOW },
        { id: 'other', model: 'gpt-6-luna', vendor: 'OpenAI', states: ['red'] },
        {
          comments: () => resolved(comments),
          checksDone: () => resolved(true),
          blockers: () => resolved([{ number: 9, open: true, labels: ['kind:decision'] }]),
        },
        5,
      ),
    ),
  );
  return picks.map((each) => each.number);
}

describe('markers: unit tests generated from this BDD description: Given marker comments, When the holder, the newest marker or the ref sort is read, Then the rules of the claim holder file hold; Given fields, When a line is printed and parsed, Then the round trip is equal', () => {
  it('[ADMK-01] a claim line has the word CLAIM and seven named fields', () => {
    const line = claim('red', RUN_A, LIVE);
    expect(line.split(' ')).toHaveLength(8);
    expect(line).toBe(
      `CLAIM stage=red worker=${AGENT} model=claude-sonnet-5-5 lease-until=${LIVE} step=work head=none run=${RUN_A}`,
    );
  });

  it('[ADMK-02] the fields are read by name, in any order', () => {
    const marker = parseMarker({
      id: 7,
      createdAt: AT,
      trusted: true,
      body: `CLAIM run=${RUN_A} lease-until=${LIVE} worker=${AGENT} stage=red head=abc123 step=x model=m`,
    });
    expect(marker).toStrictEqual({
      kind: 'claim',
      stage: 'red',
      worker: AGENT,
      leaseUntil: LIVE,
      model: 'm',
      step: 'x',
      head: 'abc123',
      run: RUN_A,
      id: 7,
      createdAt: AT,
      editedAt: AT,
    });
  });

  it('[ADMK-03] the holder is the newest claim that no released marker ends and whose lease is live', () => {
    const markers = parsed([
      [1, AT, claim('red', RUN_A, LIVE)],
      [2, LATER, released('red', RUN_A)],
      [3, LATER, claim('green', RUN_B, LIVE)],
    ]);
    expect(holderOf(markers, NOW, LEASE)?.run).toBe(RUN_B);
  });

  it('[ADMK-04] a released marker of another run is stray and ends no claim', () => {
    const markers = parsed([
      [1, AT, claim('red', RUN_A, LIVE)],
      [2, LATER, released('red', RUN_B)],
    ]);
    expect(holderOf(markers, NOW, LEASE)?.run).toBe(RUN_A);
    expect(newestOf(markers)?.kind).toBe('claim');
  });

  it('[ADMK-05] of two markers of one second the one with the lower id is older', () => {
    const closing = parsed([
      [6, AT, claim('red', RUN_A, LIVE)],
      [7, AT, released('red', RUN_A)],
    ]);
    expect(holderOf(closing, NOW, LEASE)).toBeUndefined();
    const reversed = parsed([
      [7, AT, claim('red', RUN_A, LIVE)],
      [6, AT, released('red', RUN_A)],
    ]);
    expect(holderOf(reversed, NOW, LEASE)?.id).toBe(7);
  });

  it('[ADMK-06] a ref sorts as owned, expired, released or ambiguous', () => {
    const owned = parsed([[1, AT, claim('red', RUN_A, LIVE)]]);
    expect(sortRef('red', owned, NOW, LEASE)).toBe('owned');
    const expired = parsed([[1, AT, claim('red', RUN_A, PAST)]]);
    expect(sortRef('red', expired, NOW, LEASE)).toBe('expired');
    const done = parsed([
      [1, AT, claim('red', RUN_A, LIVE)],
      [2, LATER, released('red', RUN_A)],
    ]);
    expect(sortRef('red', done, NOW, LEASE)).toBe('released');
    expect(sortRef('green', owned, NOW, LEASE)).toBe('ambiguous');
    const other = parsed([
      [1, AT, claim('red', RUN_A, LIVE)],
      [2, LATER, claim('plan', RUN_B, LIVE)],
    ]);
    expect(sortRef('red', other, NOW, LEASE)).toBe('ambiguous');
  });

  it('[ADMK-07] the start line, the end line and the job lease print and parse to the same fields', () => {
    const start = {
      at: AT,
      startId: 'octo/mbp@20261218T094000Z',
      login: 'octo',
      machine: 'mbp',
      prefix: 'mbp',
      slots: [
        { slot: 'mbp-worker-1', harness: 'claude', model: 'claude-sonnet-5-5', suffix: '' },
        {
          slot: 'mbp-worker-2',
          harness: 'opencode',
          model: 'openrouter/z-ai:glm',
          suffix: 'not-started',
        },
        { slot: 'mbp-sweep', harness: 'codex', model: 'gpt-6-luna', suffix: 'job' },
      ],
    } as const;
    expect(parseStartLine(startLine(start))).toStrictEqual(start);
    const end = {
      at: LATER,
      startId: start.startId,
      login: 'octo',
      machine: 'mbp',
      reason: 'drain',
      runs: 3,
      outcomes: new Map([
        ['completed', 2],
        ['failed', 1],
      ]),
      liveClaims: [12, 40],
    } as const;
    expect(endLine(end)).toContain(
      'reason=drain runs=3 outcomes=completed:2,failed:1 live-claims=12,40',
    );
    expect(parseEndLine(endLine(end))).toStrictEqual(end);
    const lease = {
      job: 'sweep',
      holder: AGENT,
      model: 'claude-sonnet-5-5',
      vendor: 'claude',
      leaseUntil: LIVE,
      run: RUN_A,
    } as const;
    expect(parseJobLease(jobLeaseLine(lease))).toStrictEqual(lease);
    expect(parseJobLease(jobLeaseLine({ ...lease, run: undefined }))?.run).toBeUndefined();
  });

  it('[ADMK-08] an end line with unknown live claims and none outcomes round trips', () => {
    const end = {
      at: LATER,
      startId: 'octo/mbp@20261218T094000Z',
      login: 'octo',
      machine: 'mbp',
      reason: 'crash',
      runs: 0,
      outcomes: new Map<string, number>(),
      liveClaims: 'unknown',
    } as const;
    expect(endLine(end)).toContain('outcomes=none live-claims=unknown');
    expect(parseEndLine(endLine(end))).toStrictEqual(end);
    expect(parseEndLine(endLine({ ...end, liveClaims: [] }))?.liveClaims).toStrictEqual([]);
  });

  it('[ADMK-28] an end line with a usage-unknown count prints it after the live claims and parses it back (valid)', () => {
    const end = {
      at: LATER,
      startId: 'octo/mbp@20261218T094000Z',
      login: 'octo',
      machine: 'mbp',
      reason: 'drain',
      runs: 3,
      outcomes: new Map([['completed', 3]]),
      liveClaims: [12],
      usageUnknown: 2,
    } as const;
    expect(endLine(end)).toBe(
      'CONTRIBUTE END 2026-12-18T09:50:00Z start=octo/mbp@20261218T094000Z login=octo machine=mbp reason=drain runs=3 outcomes=completed:3 live-claims=12 usage-unknown=2',
    );
    expect(parseEndLine(endLine(end))).toStrictEqual(end);
    const capped = {
      ...end,
      reason: 'cap',
      cap: { flag: 'max-minutes', current: 61, configured: 60 },
    } as const;
    expect(parseEndLine(endLine(capped))).toStrictEqual(capped);
    expect(parseEndLine(endLine(capped).replace('current=61', 'current=bad'))?.cap).toBeUndefined();
    expect(parseEndLine(endLine({ ...end, usageUnknown: 0 }))?.usageUnknown).toBe(0);
  });

  it('[ADMK-29] an end line of today parses with no usage-unknown, and a bad value is dropped and not refused (valid, invalid)', () => {
    const today =
      'CONTRIBUTE END 2026-12-18T09:50:00Z start=octo/mbp@20261218T094000Z login=octo machine=mbp reason=drain runs=3 outcomes=completed:3 live-claims=none';
    const old = parseEndLine(today);
    expect(old).toBeDefined();
    expect(old !== undefined && 'usageUnknown' in old).toBe(false);
    const bad = parseEndLine(`${today} usage-unknown=x`);
    expect(bad).toBeDefined();
    expect(bad !== undefined && 'usageUnknown' in bad).toBe(false);
  });

  it('[ADMK-09] STOP CONTRIBUTE mbp matches the prefix mbp and not the prefix mb', () => {
    const order = (body: string, prefix: string): string | undefined =>
      stopOrderOf([{ body, trusted: true }], prefix);
    expect(order('note\nSTOP CONTRIBUTE mbp\n', 'mbp')).toBe('STOP CONTRIBUTE mbp');
    expect(order('STOP CONTRIBUTE mbp', 'mb')).toBeUndefined();
    expect(order('STOP CONTRIBUTE', 'mb')).toBe('STOP CONTRIBUTE');
    expect(order('please STOP CONTRIBUTE', 'mb')).toBeUndefined();
  });

  it('[ADMK-50] stopOrderOf gives the first stop order of the trusted comments, oldest first, for the prefix or for all (valid)', () => {
    const comments = [
      { body: 'hello', trusted: true },
      { body: 'STOP CONTRIBUTE other', trusted: true },
      { body: 'note\nSTOP CONTRIBUTE mbp\n', trusted: true },
      { body: 'STOP CONTRIBUTE', trusted: true },
    ];
    expect(stopOrderOf(comments, 'mbp')).toBe('STOP CONTRIBUTE mbp');
    expect(stopOrderOf(comments.slice(3), 'mbp')).toBe('STOP CONTRIBUTE');
  });

  it('[ADMK-51] stopOrderOf ignores a stop order of an untrusted comment, even when a trusted one follows (invalid)', () => {
    const comments = [
      { body: 'STOP CONTRIBUTE', trusted: false },
      { body: 'STOP CONTRIBUTE mbp', trusted: true },
    ];
    expect(stopOrderOf(comments.slice(0, 1), 'mbp')).toBeUndefined();
    expect(stopOrderOf(comments, 'mbp')).toBe('STOP CONTRIBUTE mbp');
  });

  it('[ADMK-52] stopOrderOf gives undefined for no comment, for a prefix that does not match and for a stop word inside a sentence (exceptional)', () => {
    expect(stopOrderOf([], 'mbp')).toBeUndefined();
    expect(stopOrderOf([{ body: 'STOP CONTRIBUTE mbp', trusted: true }], 'mb')).toBeUndefined();
    expect(stopOrderOf([{ body: 'please STOP CONTRIBUTE', trusted: true }], 'mbp')).toBeUndefined();
  });

  it('[ADMK-10] only the first line counts, so a field on a second line is ignored', () => {
    const marker = parseMarker({
      id: 1,
      createdAt: AT,
      trusted: true,
      body: `CLAIM stage=red worker=${AGENT} lease-until=${LIVE}\nworker=evil run=x`,
    });
    expect(marker?.kind === 'claim' ? marker.worker : undefined).toBe(AGENT);
    expect(
      parseMarker({
        id: 2,
        createdAt: AT,
        trusted: true,
        body: `hello\n${claim('red', RUN_A, LIVE)}`,
      }),
    ).toBeUndefined();
  });

  it('[ADMK-11] a comment that starts with CLAIMED is no marker', () => {
    expect(
      parseMarker({
        id: 1,
        createdAt: AT,
        trusted: true,
        body: `CLAIMED stage=red worker=${AGENT} lease-until=${LIVE}`,
      }),
    ).toBeUndefined();
    expect(
      parseMarker({ id: 2, createdAt: AT, trusted: true, body: 'CLAIM stage=red' }),
    ).toBeUndefined();
  });

  it('[ADMK-60] parseMarker gives no marker for an untrusted CLAIM, RELEASED or TRACE comment (invalid)', () => {
    const trace = traceText({
      worker: AGENT,
      model: 'm',
      run: RUN_A,
      outcome: 'completed',
      offPath: 0,
      usage: noSessionUsage('2026-12-21'),
      record: SAMPLE_RECORD,
      steps: SAMPLE_STEPS,
      read: [],
      extra: [],
    });
    for (const body of [claim('red', RUN_A, LIVE), released('red', RUN_A), trace]) {
      expect(parseMarker({ id: 1, createdAt: AT, body, trusted: false })).toBeUndefined();
      expect(parseMarker({ id: 1, createdAt: AT, body, trusted: true })).toBeDefined();
    }
  });

  it('[ADMK-61] holderOf keeps a claim live until lease-until while the comment was edited within 2 leases (valid)', () => {
    const markers = [
      parseMarker({
        id: 1,
        createdAt: AT,
        updatedAt: '2026-12-18T09:58:00Z',
        body: claim('red', RUN_A, LIVE),
        trusted: true,
      }),
    ].flatMap((marker) => (marker === undefined ? [] : [marker]));
    expect(holderOf(markers, NOW, LEASE)?.run).toBe(RUN_A);
    expect(markers[0]?.kind === 'claim' ? markers[0].editedAt : undefined).toBe(
      '2026-12-18T09:58:00Z',
    );
  });

  it('[ADMK-62] holderOf ends a claim with lease-until 2099 at its edit time plus 2 leases (invalid)', () => {
    const forged = (now: number) =>
      holderOf(parsed([[1, AT, claim('red', RUN_A, '2099-01-01T00:00:00Z')]]), now, LEASE);
    const editedAt = Date.parse(AT);
    expect(forged(editedAt + 2 * LEASE - 1)?.run).toBe(RUN_A);
    expect(forged(editedAt + 2 * LEASE)).toBeUndefined();
    expect(forged(NOW + 24 * 60 * 60_000)).toBeUndefined();
    const claimMarker = parsed([[1, AT, claim('red', RUN_A, '2099-01-01T00:00:00Z')]])[0];
    expect(claimMarker?.kind === 'claim' ? liveUntilOf(claimMarker, LEASE) : undefined).toBe(
      editedAt + 2 * LEASE,
    );
    expect(
      sortRef(
        'red',
        parsed([[1, AT, claim('red', RUN_A, '2099-01-01T00:00:00Z')]]),
        NOW + 24 * 60 * 60_000,
        LEASE,
      ),
    ).toBe('expired');
  });

  it('[ADMK-63] a claim with an unreadable lease-until is not live, and an unreadable edit time falls back to the creation time (exceptional)', () => {
    expect(holderOf(parsed([[1, AT, claim('red', RUN_A, 'soon')]]), NOW, LEASE)).toBeUndefined();
    const marker = parseMarker({
      id: 1,
      createdAt: AT,
      updatedAt: 'yesterday',
      body: claim('red', RUN_A, LIVE),
      trusted: true,
    });
    expect(marker?.kind === 'claim' ? marker.editedAt : undefined).toBe(AT);
    expect(holderOf(marker === undefined ? [] : [marker], NOW, LEASE)?.run).toBe(RUN_A);
  });

  it('[ADMK-69][regression] holderOf keeps a claim one millisecond before its lease-until and not at it (valid, invalid)', () => {
    const markers = parsed([[1, AT, claim('red', RUN_A, LIVE)]]);
    const end = Date.parse(LIVE);
    expect([
      holderOf(markers, end - 1, LEASE)?.run,
      holderOf(markers, end, LEASE)?.run,
    ]).toStrictEqual([RUN_A, undefined]);
  });

  it('[ADMK-70][regression] a newer RELEASED of another run leaves the claim live in both readers (valid)', async () => {
    const comments: readonly Comment[] = [
      { createdAt: AT, body: claim('red', RUN_A, LIVE), trusted: true },
      { createdAt: LATER, body: released('red', RUN_B), trusted: true },
    ];
    const markers = parsed(comments.map((each, index) => [index + 1, each.createdAt, each.body]));
    expect(await pickedWith(comments.slice(0, 1))).toStrictEqual([]);
    expect(holderOf(markers, NOW, LEASE)?.run).toBe(RUN_A);
    expect(await pickedWith(comments)).toStrictEqual([]);
  });

  it('[ADMK-490][regression] matching run ids and both legacy release spellings end a claim in both readers (valid)', async () => {
    const sameRun: readonly Comment[] = [
      { createdAt: AT, body: claim('red', RUN_A, LIVE), trusted: true },
      { createdAt: LATER, body: released('red', RUN_A), trusted: true },
    ];
    const legacy = (releaseRun: string | undefined): readonly Comment[] => [
      {
        createdAt: AT,
        body: `CLAIM stage=red worker=${AGENT} model=claude-sonnet-5-5 lease-until=${LIVE}`,
        trusted: true,
      },
      { createdAt: LATER, body: released('red', releaseRun), trusted: true },
    ];
    const histories = [sameRun, legacy(undefined), legacy('none')];
    const answers = await Promise.all(
      histories.map(async (comments) => {
        const markers = parsed(
          comments.map((each, index) => [index + 1, each.createdAt, each.body]),
        );
        return [holderOf(markers, NOW, LEASE)?.run, await pickedWith(comments)];
      }),
    );
    expect(answers).toStrictEqual([
      [undefined, [1]],
      [undefined, [1]],
      [undefined, [1]],
    ]);
  });

  it('[ADMK-491] a stray between two claims is skipped in the prefix and full history (valid)', async () => {
    const comments: readonly Comment[] = [
      { createdAt: AT, body: claim('red', RUN_A, LIVE), trusted: true },
      { createdAt: LATER, body: released('red', RUN_B), trusted: true },
      {
        createdAt: '2026-12-18T09:55:00Z',
        body: claim('red', `${AGENT}@20261218T095500Z`, LIVE),
        trusted: true,
      },
    ];
    const prefixes = [comments.slice(0, 2), comments];
    const observed = await Promise.all(
      prefixes.map(async (prefix) => {
        const markers = parsed(prefix.map((each, index) => [index + 1, each.createdAt, each.body]));
        const newest = newestOf(markers);
        const holder = holderOf(markers, NOW, LEASE);
        return [newest?.id, holder?.id, await pickedWith(prefix)];
      }),
    );
    expect(observed).toStrictEqual([
      [1, 1, []],
      [3, 3, []],
    ]);
  });

  it('[ADMK-492] a stray done release does not replace the matching blocked release (valid)', async () => {
    const comments: readonly Comment[] = [
      { createdAt: AT, body: claim('red', RUN_A, LIVE), trusted: true },
      { createdAt: LATER, body: released('red', RUN_A, 'blocked'), trusted: true },
      {
        createdAt: '2026-12-18T09:55:00Z',
        body: released('red', RUN_B, 'done'),
        trusted: true,
      },
    ];
    const markers = parsed(comments.map((each, index) => [index + 1, each.createdAt, each.body]));
    expect([newestOf(markers)?.id, await pickedWith(comments, true)]).toStrictEqual([2, []]);
  });

  it('[ADMK-64] itemMarkersOf skips an untrusted VERDICT, RED READY and PLAN READY (invalid)', () => {
    const comment = (id: number, body: string, trusted: boolean): TrackerComment => ({
      id,
      url: `https://example.test/c/${String(id)}`,
      author: trusted ? 'member' : 'outsider',
      createdAt: AT,
      updatedAt: AT,
      body,
      trusted,
    });
    const bodies = [
      'PLAN READY round=1 planner=a model=m',
      'VERDICT: APPROVED',
      'RED READY round=1 worker=w model=m sha=abc',
    ];
    const snapshot = sampleSnapshot({
      issueComments: bodies.map((body, index) => comment(index + 1, body, index === 0)),
      pullComments: bodies.map((body, index) => comment(index + 10, body, false)),
    });
    expect(itemMarkersOf(snapshot).map((marker) => marker.key)).toStrictEqual(['plan-ready']);
  });

  it('[ADMK-12] a claim with a past lease gives no holder', () => {
    expect(holderOf(parsed([[1, AT, claim('red', RUN_A, PAST)]]), NOW, LEASE)).toBeUndefined();
    expect(holderOf([], NOW, LEASE)).toBeUndefined();
  });

  it('[ADMK-13] markerTextsOf reads each key and its text from the markers file', () => {
    const texts = markerTextsOf(
      [
        '# Markers',
        '- A marker is a comment that starts with a fixed word.',
        '- `claim`: `CLAIM stage=<state> worker=<agent id>`. The run id is elsewhere.',
        '- `plan-ready`: `PLAN READY round=<r> planner=<id> model=<model>`.',
      ].join('\n'),
    );
    expect([...texts.keys()]).toStrictEqual(['claim', 'plan-ready']);
    expect(texts.get('plan-ready')).toBe('`PLAN READY round=<r> planner=<id> model=<model>`.');
  });

  it('[ADMK-14B] a trace text with the outcome stopped parses, and an unknown outcome does not (valid, invalid)', () => {
    const stopped = traceText({
      worker: AGENT,
      model: 'm',
      run: RUN_A,
      outcome: 'stopped',
      offPath: 0,
      usage: noSessionUsage('2026-12-21'),
      record: SAMPLE_RECORD,
      steps: SAMPLE_STEPS,
      read: [],
      extra: [],
    });
    expect(parseMarker({ id: 3, createdAt: AT, trusted: true, body: stopped })).toMatchObject({
      kind: 'trace',
      outcome: 'stopped',
    });
    expect(
      parseMarker({
        id: 3,
        createdAt: AT,
        trusted: true,
        body: stopped.replace('outcome=stopped', 'outcome=lost-in-space'),
      }),
    ).toBeUndefined();
  });

  it('[ADMK-14] a trace text and a released line print and parse by name', () => {
    const text = traceText({
      worker: AGENT,
      model: 'claude-sonnet-5-5',
      run: RUN_A,
      outcome: 'completed',
      offPath: 0,
      usage: reportedUsage({ tokensIn: 1, tokensCached: 2, tokensOut: 3 }, 1.5, '2026-12-21'),
      record: SAMPLE_RECORD,
      steps: SAMPLE_STEPS,
      read: ['AGENTS.md', 'ai-sdlc/tasks/a.md'],
      extra: ['guess in a.md: the step'],
    });
    expect(text.split('\n')).toHaveLength(4);
    expect(parseMarker({ id: 3, createdAt: AT, trusted: true, body: text })).toStrictEqual({
      kind: 'trace',
      worker: AGENT,
      model: 'claude-sonnet-5-5',
      run: RUN_A,
      outcome: 'completed',
      offPath: 0,
      tokens: 6,
      tokensIn: 1,
      tokensCached: 2,
      tokensOut: 3,
      cost: 1.5,
      price: '2026-12-21',
      usage: 'reported',
      issue: 3611,
      stage: 'green',
      round: 2,
      harness: 'claude',
      stageSince: '2026-12-21T17:58:40Z',
      claimed: '2026-12-21T18:15:02Z',
      ended: '2026-12-21T18:41:37Z',
      agentS: 1210,
      gatesS: 244,
      heavyWaitS: 95,
      failureClass: 'none',
      gate: 'clean-room',
      id: 3,
      createdAt: AT,
    });
    expect(
      parseMarker({
        id: 4,
        createdAt: AT,
        trusted: true,
        body: released('red', undefined, 'lease-expired'),
      }),
    ).toStrictEqual({
      kind: 'released',
      stage: 'red',
      worker: AGENT,
      leaseUntil: 'none',
      reason: 'lease-expired',
      id: 4,
      createdAt: AT,
    });
    expect(
      parseMarker({ id: 5, createdAt: AT, trusted: true, body: 'TRACE worker=a model=b' }),
    ).toBeUndefined();
  });

  it('[ADMK-15] a start or an end line that lacks a field or holds a bad value is not parsed', () => {
    expect(parseStartLine('CONTRIBUTE START 2026-12-18T09:40:00Z start=a login=b')).toBeUndefined();
    expect(parseStartLine('hello')).toBeUndefined();
    expect(
      parseEndLine(
        'CONTRIBUTE END x start=a login=b machine=c reason=fire runs=1 outcomes=none live-claims=none',
      ),
    ).toBeUndefined();
    expect(
      parseJobLease('JOB LEASE job=Nap holder=a model=b vendor=c lease-until=d run=none'),
    ).toBeUndefined();
  });

  it('[ADMK-5262-1] a lease line of a well-formed job that this build does not know is parsed, and a line of the job worker or of a malformed name is not (valid, invalid)', () => {
    const line = (job: string) =>
      `JOB LEASE job=${job} holder=a/b/c model=m vendor=v lease-until=${AT} run=none`;
    expect(parseJobLease(line('main-care'))?.job).toBe('main-care');
    for (const job of ['worker', 'Main', 'a_b', '']) {
      expect(parseJobLease(line(job))).toBeUndefined();
    }
  });

  it('[ADMK-16] a start line whose slot holds a harness id that this build does not know is parsed with that id (valid)', () => {
    const line = `CONTRIBUTE START ${AT} start=octo/mbp@20261218T094000Z login=octo machine=mbp prefix=mbp slots=s1:pi:model-x,s2:claude:claude-sonnet-5-5`;
    expect(parseStartLine(line)?.slots).toStrictEqual([
      { slot: 's1', harness: 'pi', model: 'model-x', suffix: '' },
      { slot: 's2', harness: 'claude', model: 'claude-sonnet-5-5', suffix: '' },
    ]);
  });

  it('[ADMK-17] a start line whose slot holds a harness id that is not a slug is not parsed (invalid)', () => {
    const base = `CONTRIBUTE START ${AT} start=octo/mbp@20261218T094000Z login=octo machine=mbp prefix=mbp slots=`;
    expect(parseStartLine(`${base}s1:Bad:m`)).toBeUndefined();
    expect(parseStartLine(`${base}s1::m`)).toBeUndefined();
    expect(parseStartLine(`${base}s1:9x:m`)).toBeUndefined();
    expect(parseStartLine(`${base}s1:${'a'.repeat(33)}:m`)).toBeUndefined();
  });
});

const SAMPLE_START: StartLineFields = {
  at: '2026-12-21T09:00:00Z',
  startId: 'octo/mbp@20261221T090000Z',
  login: 'octo',
  machine: 'mbp',
  prefix: 'mbp',
  slots: [
    { slot: 'mbp-worker-1', harness: 'claude', model: 'claude-sonnet-5-5', suffix: '' },
    { slot: 'mbp-worker-2', harness: 'codex', model: 'gpt-6-luna', suffix: '' },
    { slot: 'mbp-worker-3', harness: 'opencode', model: 'openrouter/glm-5', suffix: 'not-started' },
    { slot: 'mbp-sweep', harness: 'claude', model: 'claude-opus-5-5', suffix: 'job' },
  ],
};

const SAMPLE_LINES: readonly SlotLine[] = [
  {
    slot: 'mbp-worker-1',
    state: 'works',
    since: '2026-12-21T09:41:12Z',
    item: 3624,
    runs: 2,
    skips: new Map(),
  },
  {
    slot: 'mbp-worker-2',
    state: 'idle',
    since: '2026-12-21T09:20:00Z',
    item: undefined,
    runs: 1,
    skips: new Map([
      ['cooldown', 1],
      ['live-claim', 2],
      ['vendor-rule', 3],
    ]),
  },
  {
    slot: 'mbp-worker-3',
    state: 'not-started',
    since: '2026-12-21T09:00:00Z',
    item: undefined,
    runs: 0,
    skips: new Map(),
  },
  {
    slot: 'mbp-sweep',
    state: 'job',
    since: '2026-12-21T09:52:30Z',
    item: undefined,
    runs: 3,
    skips: new Map(),
  },
];

const SAMPLE_TEXT = [
  'CONTRIBUTE START 2026-12-21T09:00:00Z start=octo/mbp@20261221T090000Z login=octo machine=mbp prefix=mbp slots=mbp-worker-1:claude:claude-sonnet-5-5,mbp-worker-2:codex:gpt-6-luna,mbp-worker-3:opencode:openrouter/glm-5:not-started,mbp-sweep:claude:claude-opus-5-5:job beat=2026-12-21T10:04:00Z',
  'SLOT mbp-worker-1 state=works since=2026-12-21T09:41:12Z item=3624 runs=2 skips=none',
  'SLOT mbp-worker-2 state=idle since=2026-12-21T09:20:00Z item=none runs=1 skips=live-claim:2,vendor-rule:3,cooldown:1',
  'SLOT mbp-worker-3 state=not-started since=2026-12-21T09:00:00Z item=none runs=0 skips=none',
  'SLOT mbp-sweep state=job since=2026-12-21T09:52:30Z item=none runs=3 skips=none',
].join('\n');

describe('start comment: unit tests generated from this BDD description: Given a start line with a beat time and one slot line for each slot, When the comment is printed and read, Then the text is exact, a comment of today with no beat parses with the new fields absent, and a bad new field is skipped and never makes the parse refuse the comment', () => {
  it('[ADMK-18] a start comment with a beat and four slot lines prints the exact text and parses back to the same fields (valid)', () => {
    const text = startComment({ ...SAMPLE_START, beat: '2026-12-21T10:04:00Z' }, SAMPLE_LINES);
    expect(text).toBe(SAMPLE_TEXT);
    const read = parseStartLine(text);
    expect(read?.beat).toBe('2026-12-21T10:04:00Z');
    expect(read?.slots).toStrictEqual(SAMPLE_START.slots);
    expect(read?.slotLines).toStrictEqual([
      {
        slot: 'mbp-worker-1',
        state: 'works',
        since: '2026-12-21T09:41:12Z',
        item: 3624,
        runs: 2,
        skips: new Map(),
      },
      {
        slot: 'mbp-worker-2',
        state: 'idle',
        since: '2026-12-21T09:20:00Z',
        runs: 1,
        skips: new Map([
          ['live-claim', 2],
          ['vendor-rule', 3],
          ['cooldown', 1],
        ]),
      },
      {
        slot: 'mbp-worker-3',
        state: 'not-started',
        since: '2026-12-21T09:00:00Z',
        runs: 0,
        skips: new Map(),
      },
      {
        slot: 'mbp-sweep',
        state: 'job',
        since: '2026-12-21T09:52:30Z',
        runs: 3,
        skips: new Map(),
      },
    ]);
    expect(SAMPLE_LINES.map(slotLine)[1]).toBe(
      'SLOT mbp-worker-2 state=idle since=2026-12-21T09:20:00Z item=none runs=1 skips=live-claim:2,vendor-rule:3,cooldown:1',
    );
  });

  it('[ADMK-19] a start comment of today with no beat and no slot line parses with the fields of today, and beat and slotLines are absent (valid)', () => {
    const text = startComment(SAMPLE_START, []);
    expect(text).toBe(SAMPLE_TEXT.split('\n')[0]?.replace(' beat=2026-12-21T10:04:00Z', ''));
    const read = parseStartLine(`${text}\nA free note below the line.`);
    expect(read).toStrictEqual(SAMPLE_START);
    expect('beat' in (read ?? {})).toBe(false);
    expect('slotLines' in (read ?? {})).toBe(false);
  });

  it('[ADMK-20] unknown fields, an unknown state, an unknown code, a bad count and a bad time in a slot line are skipped, and the comment still parses (invalid)', () => {
    const first = `${SAMPLE_TEXT.split('\n')[0] ?? ''} future=1`.replace(
      'beat=2026-12-21T10:04:00Z',
      'beat=yesterday',
    );
    const body = [
      first,
      'SLOT s1 state=dancing since=late item=#7 runs=-1 skips=live-claim:2,made-up:4,cooldown:x,blocker:1 future=9',
      'SLOT s2 state=idle since=2026-12-21T09:20:00Z item=none runs=1 skips=none extra',
    ].join('\n');
    const read = parseStartLine(body);
    expect(read?.slots).toStrictEqual(SAMPLE_START.slots);
    expect('beat' in (read ?? {})).toBe(false);
    expect(read?.slotLines).toStrictEqual([
      {
        slot: 's1',
        skips: new Map([
          ['live-claim', 2],
          ['blocker', 1],
        ]),
      },
      { slot: 's2', state: 'idle', since: '2026-12-21T09:20:00Z', runs: 1, skips: new Map() },
    ]);
  });

  it('[ADMK-21] a CRLF body, a SLOT line with no slot name, a second line for the same slot and an empty skips field never make the parse refuse the comment (exceptional)', () => {
    const lines = SAMPLE_TEXT.split('\n');
    const body = [
      lines[0],
      'SLOT',
      'SLOT state=idle',
      'SLOT s1 state=idle since=2026-12-21T09:20:00Z item=5 runs=1 skips=',
      'SLOT s1 state=works since=2026-12-21T09:30:00Z item=6 runs=2 skips=none',
      'SLOTS s3 state=idle',
      '',
    ].join('\r\n');
    const read = parseStartLine(body);
    expect(read?.beat).toBe('2026-12-21T10:04:00Z');
    expect(read?.slotLines).toStrictEqual([
      {
        slot: 's1',
        state: 'idle',
        since: '2026-12-21T09:20:00Z',
        item: 5,
        runs: 1,
        skips: new Map(),
      },
    ]);
    expect(parseSlotLines('')).toStrictEqual([]);
    expect(parseSlotLines('no start line at all')).toStrictEqual([]);
  });

  it('[ADMK-22] the contribute-start text of markers.md names every skip code and every slot state (valid)', () => {
    const root = path.resolve(import.meta.dirname, '../../../..');
    const texts = markerTextsOf(
      readFileSync(path.join(root, 'ai-sdlc/common-knowledge/tracker/markers.md'), 'utf8'),
    );
    const text = texts.get('contribute-start') ?? '';
    for (const code of SKIP_CODES) expect(text).toContain(`\`${code}\``);
    expect(text).toContain(`state=<${SLOT_STATES.join('|')}>`);
    expect(text).toContain('beat=<UTC ISO time>');
  });
});

describe('pausedRoundsOf: unit tests generated from this BDD description: Given the markers of an item with paused TRACE markers of an agent, When the paused runs in a row are counted from the newest marker, Then the count stops at another outcome, another worker or a RELEASED marker, and passes the own claims', () => {
  const trace = (
    id: number,
    outcome: string,
    worker = AGENT,
  ): readonly [number, string, string] => [
    id,
    AT,
    `TRACE worker=${worker} model=m run=${worker}@${String(id)} outcome=${outcome} off-path=0 tokens=1 cost=0`,
  ];

  it('[ADMK-65] pausedRoundsOf counts the newest paused traces of the agent in a row and stops at another outcome, another worker or a RELEASED marker (valid, invalid)', () => {
    const own = [1, AT, claim('red', RUN_A, LIVE)] as const;
    expect(pausedRoundsOf(parsed([trace(1, 'paused'), own, trace(2, 'paused')]), AGENT)).toBe(2);
    expect(
      pausedRoundsOf(parsed([trace(1, 'paused'), trace(2, 'failed'), trace(3, 'paused')]), AGENT),
    ).toBe(1);
    expect(pausedRoundsOf(parsed([trace(1, 'paused'), trace(2, 'paused', 'other')]), AGENT)).toBe(
      0,
    );
    expect(
      pausedRoundsOf(parsed([trace(1, 'paused'), [2, AT, released('red', RUN_A)]]), AGENT),
    ).toBe(0);
    expect(pausedRoundsOf([], AGENT)).toBe(0);
  });

  it('[ADMK-66] sortRef sorts the unreleased claim of a stage as released once a newer claim of another stage has come and gone, so the stage can be claimed again (valid)', () => {
    const run = `${AGENT}@20261218T093000Z`;
    const superseded = parsed([
      [1, '2026-12-18T09:00:00Z', claim('code-review', run, PAST)],
      [2, AT, claim('green', RUN_A, LIVE)],
      [3, LATER, released('green', RUN_A)],
    ]);
    expect(sortRef('code-review', superseded, NOW, LEASE)).toBe('released');
    expect(sortRef('green', superseded, NOW, LEASE)).toBe('released');
  });

  it('[ADMK-67] sortRef keeps expired for the newest claim, and ambiguous for a claim that a live claim of another stage or its own live lease covers (invalid, exceptional)', () => {
    const run = `${AGENT}@20261218T093000Z`;
    const newest = parsed([[1, AT, claim('code-review', run, PAST)]]);
    expect(sortRef('code-review', newest, NOW, LEASE)).toBe('expired');
    const covered = parsed([
      [1, '2026-12-18T09:00:00Z', claim('code-review', run, PAST)],
      [2, AT, claim('green', RUN_A, LIVE)],
    ]);
    expect(sortRef('code-review', covered, NOW, LEASE)).toBe('ambiguous');
    const liveOld = parsed([
      [1, '2026-12-18T09:30:00Z', claim('code-review', run, LIVE)],
      [2, AT, claim('green', RUN_A, PAST)],
      [3, LATER, released('green', RUN_A)],
    ]);
    expect(sortRef('code-review', liveOld, NOW, LEASE)).toBe('ambiguous');
    const staleSuperseder = parsed([
      [1, '2026-12-18T09:00:00Z', claim('code-review', run, PAST)],
      [2, AT, claim('green', RUN_A, PAST)],
    ]);
    expect(sortRef('code-review', staleSuperseder, NOW, LEASE)).toBe('released');
    expect(sortRef('green', staleSuperseder, NOW, LEASE)).toBe('expired');
  });
});
