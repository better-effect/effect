import { describe, expect, it } from '@rstest/core';
import { gapUsage, noSessionUsage, reportedUsage } from '@better-effect/zf-model';
import type { Usage } from '@better-effect/zf-model';
import { parseMarker } from '../src/markers.ts';
import { traceText } from '../src/trace-marker.ts';
import { tracePassesOf, traceStepsOf } from '../src/trace-record.ts';
import { SAMPLE_RECORD, sampleTraceFields } from '../src/testkit/trace-fixtures.ts';

const AGENT = 'octo/mbp/mbp-worker-1';
const RUN = `${AGENT}@20261221T181502Z`;
const AT = '2026-12-21T18:41:37Z';
const WORKER = 'valorkin/mac/hd-worker-2';
const WORKER_RUN = `${WORKER}@20261221T181502Z`;
const SWEEP = 'valorkin/mac/hd-sweep';
const SWEEP_RUN = `${SWEEP}@20261221T190000Z`;

const REPORTED = reportedUsage(
  { tokensIn: 40_211, tokensCached: 1_790_034, tokensOut: 12_965 },
  0.3890754,
  '2026-12-21',
);

function bodyOf(usage: Usage = REPORTED): string {
  return traceText(
    sampleTraceFields({
      usage,
      read: ['common-knowledge/tracker/markers.md'],
    }),
  );
}

const TAIL =
  'issue=3611 stage=green round=2 harness=claude stage-since=2026-12-21T17:58:40Z claimed=2026-12-21T18:15:02Z ended=2026-12-21T18:41:37Z agent-s=1210 gates-s=244 heavy-wait-s=95 class=none gate=clean-room';
const OLD_LINE = `TRACE worker=${AGENT} model=claude-sonnet-5-5 run=${RUN} outcome=completed off-path=1 tokens=5 cost=0`;

describe('trace marker: unit tests generated from this BDD description: Given trace fields or a trace comment, When the first line is printed or parsed, Then every field is printed in its order, a trace of today parses with the new fields absent, a bad new field is dropped alone, and cost=unpriced parses', () => {
  it('[ADMK-31] prints the tokens by kind, the cost with four decimals, the price date and the usage word after the fields of today (valid)', () => {
    expect(bodyOf().split('\n')).toStrictEqual([
      `TRACE worker=${AGENT} model=claude-sonnet-5-5 run=${RUN} outcome=handed-off off-path=0 tokens=1843210 tokens-in=40211 tokens-cached=1790034 tokens-out=12965 cost=0.3891 price=2026-12-21 usage=reported ${TAIL}`,
      'read: common-knowledge/tracker/markers.md',
      'steps: claim-an-item:9,write-the-code:1586',
    ]);
    expect(bodyOf(noSessionUsage('2026-12-21')).split('\n')[0]).toBe(
      `TRACE worker=${AGENT} model=claude-sonnet-5-5 run=${RUN} outcome=handed-off off-path=0 tokens=0 tokens-in=0 tokens-cached=0 tokens-out=0 cost=0.0000 price=2026-12-21 usage=no-session ${TAIL}`,
    );
    expect(bodyOf(gapUsage('no-telemetry', '2026-12-21')).split('\n')[0]).toBe(
      `TRACE worker=${AGENT} model=claude-sonnet-5-5 run=${RUN} outcome=handed-off off-path=0 tokens=unknown tokens-in=unknown tokens-cached=unknown tokens-out=unknown cost=unknown price=2026-12-21 usage=no-telemetry ${TAIL}`,
    );
  });

  it('[ADMK-32] parses a trace of today with the new fields absent (valid, regression)', () => {
    const parsed = parseMarker({ id: 3, createdAt: AT, trusted: true, body: OLD_LINE });
    expect(parsed).toStrictEqual({
      kind: 'trace',
      worker: AGENT,
      model: 'claude-sonnet-5-5',
      run: RUN,
      outcome: 'completed',
      offPath: 1,
      tokens: 5,
      cost: 0,
      id: 3,
      createdAt: AT,
    });
    expect(parsed !== undefined && 'tokensIn' in parsed).toBe(false);
    expect(parsed !== undefined && 'usage' in parsed).toBe(false);
  });

  it('[ADMK-33] parses the printed line back, cost=unpriced and tokens=unknown with the reason (valid)', () => {
    expect(parseMarker({ id: 3, createdAt: AT, trusted: true, body: bodyOf() })).toStrictEqual({
      kind: 'trace',
      worker: AGENT,
      model: 'claude-sonnet-5-5',
      run: RUN,
      outcome: 'handed-off',
      offPath: 0,
      tokens: 1_843_210,
      tokensIn: 40_211,
      tokensCached: 1_790_034,
      tokensOut: 12_965,
      cost: 0.3891,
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
    const unpriced = reportedUsage(
      { tokensIn: 1, tokensCached: 2, tokensOut: 3 },
      'unpriced',
      '2026-12-21',
    );
    expect(
      parseMarker({ id: 4, createdAt: AT, trusted: true, body: bodyOf(unpriced) }),
    ).toMatchObject({
      tokens: 6,
      cost: 'unpriced',
      usage: 'reported',
    });
    const gap = gapUsage('no-telemetry', '2026-12-21');
    expect(parseMarker({ id: 5, createdAt: AT, trusted: true, body: bodyOf(gap) })).toMatchObject({
      tokens: 'unknown',
      tokensIn: 'unknown',
      cost: 'unknown',
      usage: 'no-telemetry',
    });
  });

  it('[ADMK-34] drops a new field that does not parse and keeps the marker (invalid)', () => {
    const parsed = parseMarker({
      id: 3,
      createdAt: AT,
      trusted: true,
      body: `${OLD_LINE} tokens-in=abc usage=bogus tokens-out=7`,
    });
    expect(parsed).toMatchObject({ kind: 'trace', tokens: 5, tokensOut: 7 });
    expect(parsed !== undefined && 'tokensIn' in parsed).toBe(false);
    expect(parsed !== undefined && 'usage' in parsed).toBe(false);
  });

  it('[ADMK-35] skips a field that it does not know and still refuses an empty cost (exceptional)', () => {
    expect(
      parseMarker({ id: 3, createdAt: AT, trusted: true, body: `${OLD_LINE} foo=1` }),
    ).toMatchObject({
      kind: 'trace',
      cost: 0,
    });
    expect(
      parseMarker({
        id: 3,
        createdAt: AT,
        trusted: true,
        body: OLD_LINE.replace('cost=0', 'cost='),
      }),
    ).toBeUndefined();
    expect(
      parseMarker({
        id: 3,
        createdAt: AT,
        trusted: true,
        body: OLD_LINE.replace('cost=0', 'cost=nope'),
      }),
    ).toBeUndefined();
  });

  it('[ADMK-30] prints one unpriced line after the read line for the models with no price, and no line when every model has a price (valid)', () => {
    const side = reportedUsage({ tokensIn: 1, tokensCached: 2, tokensOut: 3 }, 0.5, '2026-12-21', [
      { model: 'codex-auto-review', tokens: 40 },
      { model: 'x-model', tokens: 11 },
    ]);
    expect(bodyOf(side).split('\n')).toStrictEqual([
      `TRACE worker=${AGENT} model=claude-sonnet-5-5 run=${RUN} outcome=handed-off off-path=0 tokens=6 tokens-in=1 tokens-cached=2 tokens-out=3 cost=0.5000 price=2026-12-21 usage=reported ${TAIL}`,
      'read: common-knowledge/tracker/markers.md',
      'steps: claim-an-item:9,write-the-code:1586',
      'unpriced: codex-auto-review:40,x-model:11',
    ]);
    expect(bodyOf().split('\n')).toHaveLength(3);
  });

  it('[ADMK-36] prints the worker run byte for byte: the first line, the read line, the steps line and the extra lines (valid)', () => {
    const text = traceText({
      worker: WORKER,
      model: 'claude-sonnet-5-5',
      run: WORKER_RUN,
      outcome: 'handed-off',
      offPath: 0,
      usage: REPORTED,
      record: { ...SAMPLE_RECORD },
      steps: [
        { step: 'claim-an-item', seconds: 9 },
        { step: 'write-the-code', seconds: 1586 },
      ],
      read: ['common-knowledge/tracker/markers.md', 'responsibilities/green/write-the-code.md'],
      extra: ['self-check: clean'],
    });
    expect(text).toBe(
      [
        'TRACE worker=valorkin/mac/hd-worker-2 model=claude-sonnet-5-5 run=valorkin/mac/hd-worker-2@20261221T181502Z outcome=handed-off off-path=0 tokens=1843210 tokens-in=40211 tokens-cached=1790034 tokens-out=12965 cost=0.3891 price=2026-12-21 usage=reported issue=3611 stage=green round=2 harness=claude stage-since=2026-12-21T17:58:40Z claimed=2026-12-21T18:15:02Z ended=2026-12-21T18:41:37Z agent-s=1210 gates-s=244 heavy-wait-s=95 class=none gate=clean-room',
        'read: common-knowledge/tracker/markers.md responsibilities/green/write-the-code.md',
        'steps: claim-an-item:9,write-the-code:1586',
        'self-check: clean',
      ].join('\n'),
    );
  });

  it('[ADMK-37] prints a job run byte for byte: the job name as stage, round none, an empty read line and unknown stage-since (valid)', () => {
    const text = traceText({
      worker: SWEEP,
      model: 'gpt-6-luna',
      run: SWEEP_RUN,
      outcome: 'completed',
      offPath: 0,
      usage: reportedUsage(
        { tokensIn: 61_202, tokensCached: 331_776, tokensOut: 9_135 },
        0.01400546,
        '2026-12-21',
      ),
      record: {
        issue: 239,
        stage: 'sweep',
        round: 'none',
        harness: 'codex',
        stageSince: 'unknown',
        claimed: '2026-12-21T19:00:00Z',
        ended: '2026-12-21T19:07:12Z',
        agentS: 401,
        gatesS: 0,
        heavyWaitS: 0,
        failureClass: 'none',
        gate: 'none',
      },
      steps: [{ step: 'job-lease', seconds: 432 }],
      read: [],
      extra: ['self-check: no worktree'],
    });
    expect(text).toBe(
      [
        'TRACE worker=valorkin/mac/hd-sweep model=gpt-6-luna run=valorkin/mac/hd-sweep@20261221T190000Z outcome=completed off-path=0 tokens=402113 tokens-in=61202 tokens-cached=331776 tokens-out=9135 cost=0.0140 price=2026-12-21 usage=reported issue=239 stage=sweep round=none harness=codex stage-since=unknown claimed=2026-12-21T19:00:00Z ended=2026-12-21T19:07:12Z agent-s=401 gates-s=0 heavy-wait-s=0 class=none gate=none',
        'read: ',
        'steps: job-lease:432',
        'self-check: no worktree',
      ].join('\n'),
    );
  });

  it('[ADMK-38] parses every new field of a printed line, and a line of the first part has the new fields absent (valid, regression)', () => {
    const parsed = parseMarker({ id: 3, createdAt: AT, trusted: true, body: bodyOf() });
    expect(parsed).toMatchObject({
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
    });
    const unknown = traceText(
      sampleTraceFields({
        record: {
          ...SAMPLE_RECORD,
          round: 'unknown',
          stageSince: 'unknown',
          agentS: 'unknown',
          gatesS: 'unknown',
          heavyWaitS: 'unknown',
        },
        steps: [],
      }),
    );
    expect(parseMarker({ id: 4, createdAt: AT, trusted: true, body: unknown })).toMatchObject({
      round: 'unknown',
      stageSince: 'unknown',
      agentS: 'unknown',
      gatesS: 'unknown',
      heavyWaitS: 'unknown',
    });
    const first =
      'TRACE worker=octo/mbp/mbp-worker-1 model=m run=octo/mbp/mbp-worker-1@20261221T181502Z outcome=completed off-path=0 tokens=6 tokens-in=1 tokens-cached=2 tokens-out=3 cost=0.5000 price=2026-12-21 usage=reported';
    const old = parseMarker({ id: 5, createdAt: AT, trusted: true, body: first });
    expect(old).toMatchObject({ kind: 'trace', tokens: 6, usage: 'reported' });
    for (const key of [
      'issue',
      'stage',
      'round',
      'harness',
      'stageSince',
      'claimed',
      'ended',
      'agentS',
      'gatesS',
      'heavyWaitS',
      'failureClass',
      'gate',
    ]) {
      expect(old !== undefined && key in old, key).toBe(false);
    }
  });

  it('[ADMK-39] drops a value that does not parse and keeps the marker: class=bogus, round=x, agent-s=-3, a bad time (invalid)', () => {
    const bad = bodyOf()
      .replace('class=none', 'class=bogus')
      .replace('round=2', 'round=x')
      .replace('agent-s=1210', 'agent-s=-3')
      .replace('claimed=2026-12-21T18:15:02Z', 'claimed=yesterday')
      .replace('issue=3611', 'issue=abc');
    const parsed = parseMarker({ id: 3, createdAt: AT, trusted: true, body: bad });
    expect(parsed).toMatchObject({ kind: 'trace', tokens: 1_843_210, gatesS: 244, stage: 'green' });
    for (const key of ['failureClass', 'round', 'agentS', 'claimed', 'issue']) {
      expect(parsed !== undefined && key in parsed, key).toBe(false);
    }
  });

  it('[ADMK-40] traceStepsOf gives undefined for a body with no steps line, an empty list for steps: none, and undefined for a bad pair (exceptional)', () => {
    expect(traceStepsOf('TRACE worker=a\nread: x\nself-check: clean')).toBeUndefined();
    expect(traceStepsOf('TRACE worker=a\nread: \nsteps: none')).toStrictEqual([]);
    expect(traceStepsOf(bodyOf())).toStrictEqual([
      { step: 'claim-an-item', seconds: 9 },
      { step: 'write-the-code', seconds: 1586 },
    ]);
    expect(traceStepsOf('x\nsteps: a:1,b')).toBeUndefined();
    expect(traceStepsOf('x\nsteps: a:-1')).toBeUndefined();
    expect(traceStepsOf('x\nsteps: a:b:12')).toStrictEqual([{ step: 'a:b', seconds: 12 }]);
  });

  it('[ADMK-41] prints the passes line after the steps line and before the unpriced line, with the cost at four decimals, and prints none when there are no totals (valid)', () => {
    const side = reportedUsage({ tokensIn: 1, tokensCached: 2, tokensOut: 3 }, 0.5, '2026-12-21', [
      { model: 'x-model', tokens: 11 },
    ]);
    const lines = traceText(
      sampleTraceFields({
        usage: side,
        passes: { count: 5, tokens: 1200, cost: 0.123_456 },
      }),
    ).split('\n');
    expect(lines.slice(1)).toStrictEqual([
      'read: ',
      'steps: claim-an-item:9,write-the-code:1586',
      'passes: 5 tokens=1200 cost=0.1235',
      'unpriced: x-model:11',
    ]);
    expect(
      traceText(sampleTraceFields({ passes: { count: 3, tokens: 'unknown', cost: 'unknown' } }))
        .split('\n')
        .at(3),
    ).toBe('passes: 3 tokens=unknown cost=unknown');
    expect(traceText(sampleTraceFields()).split('\n')).toHaveLength(3);
  });

  it('[ADMK-42] reads the passes line back from a printed body, and gives none for a body with no line (valid)', () => {
    const body = traceText(
      sampleTraceFields({ passes: { count: 4, tokens: 900, cost: 0.0123 }, extra: ['cause: x'] }),
    );
    expect(tracePassesOf(body)).toStrictEqual({ count: 4, tokens: 900, cost: 0.0123 });
    const unknown = traceText(
      sampleTraceFields({ passes: { count: 2, tokens: 'unknown', cost: 'unknown' } }),
    );
    expect(tracePassesOf(unknown)).toStrictEqual({ count: 2, tokens: 'unknown', cost: 'unknown' });
    expect(tracePassesOf(bodyOf())).toBeUndefined();
    expect(tracePassesOf(OLD_LINE)).toBeUndefined();
  });

  it('[ADMK-43] gives no passes for a line that does not parse, and the marker of the same body still parses (invalid, exceptional)', () => {
    for (const bad of [
      'passes: ',
      'passes: x tokens=1 cost=1',
      'passes: 2 tokens=abc cost=1',
      'passes: 2 tokens=1 cost=nope',
      'passes: 2 tokens=1',
      'passes: 0 tokens=0 cost=0.0000 extra',
    ]) {
      expect([bad, tracePassesOf(`${bodyOf()}\n${bad}`)]).toStrictEqual([bad, undefined]);
      expect(
        parseMarker({ id: 3, createdAt: AT, trusted: true, body: `${bodyOf()}\n${bad}` }),
      ).toStrictEqual(parseMarker({ id: 3, createdAt: AT, trusted: true, body: bodyOf() }));
    }
    const printed = traceText(
      sampleTraceFields({ passes: { count: 4, tokens: 900, cost: 0.0123 } }),
    );
    expect(parseMarker({ id: 3, createdAt: AT, trusted: true, body: printed })).toStrictEqual(
      parseMarker({ id: 3, createdAt: AT, trusted: true, body: traceText(sampleTraceFields()) }),
    );
  });
});
