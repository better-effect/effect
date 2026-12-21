import { describe, expect, it } from '@rstest/core';
import { gapUsage, noSessionUsage, reportedUsage } from '@better-effect/zf-model';
import { parseMarker, traceText } from '../src/markers.ts';

const AGENT = 'octo/mbp/mbp-worker-1';
const RUN = `${AGENT}@20261221T181502Z`;
const AT = '2026-12-21T18:41:37Z';

const REPORTED = reportedUsage(
  { tokensIn: 40_211, tokensCached: 1_790_034, tokensOut: 12_965 },
  0.3890754,
  '2026-12-21',
);

function bodyOf(usage = REPORTED): string {
  return traceText({
    worker: AGENT,
    model: 'claude-sonnet-5-5',
    run: RUN,
    outcome: 'handed-off',
    offPath: 0,
    usage,
    read: ['common-knowledge/tracker/markers.md'],
    extra: [],
  });
}

const OLD_LINE = `TRACE worker=${AGENT} model=claude-sonnet-5-5 run=${RUN} outcome=completed off-path=1 tokens=5 cost=0`;

describe('trace marker: unit tests generated from this BDD description: Given trace fields or a trace comment, When the first line is printed or parsed, Then every field is printed in its order, a trace of today parses with the new fields absent, a bad new field is dropped alone, and cost=unpriced parses', () => {
  it('[ADMK-18] prints the tokens by kind, the cost with four decimals, the price date and the usage word after the fields of today (valid)', () => {
    expect(bodyOf().split('\n')).toStrictEqual([
      `TRACE worker=${AGENT} model=claude-sonnet-5-5 run=${RUN} outcome=handed-off off-path=0 tokens=1843210 tokens-in=40211 tokens-cached=1790034 tokens-out=12965 cost=0.3891 price=2026-12-21 usage=reported`,
      'read: common-knowledge/tracker/markers.md',
    ]);
    expect(bodyOf(noSessionUsage('2026-12-21')).split('\n')[0]).toBe(
      `TRACE worker=${AGENT} model=claude-sonnet-5-5 run=${RUN} outcome=handed-off off-path=0 tokens=0 tokens-in=0 tokens-cached=0 tokens-out=0 cost=0.0000 price=2026-12-21 usage=no-session`,
    );
    expect(bodyOf(gapUsage('no-telemetry', '2026-12-21')).split('\n')[0]).toBe(
      `TRACE worker=${AGENT} model=claude-sonnet-5-5 run=${RUN} outcome=handed-off off-path=0 tokens=unknown tokens-in=unknown tokens-cached=unknown tokens-out=unknown cost=unknown price=2026-12-21 usage=no-telemetry`,
    );
  });

  it('[ADMK-19] parses a trace of today with the new fields absent (valid, regression)', () => {
    const parsed = parseMarker({ id: 3, createdAt: AT, body: OLD_LINE });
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

  it('[ADMK-20] parses the printed line back, cost=unpriced and tokens=unknown with the reason (valid)', () => {
    expect(parseMarker({ id: 3, createdAt: AT, body: bodyOf() })).toStrictEqual({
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
      id: 3,
      createdAt: AT,
    });
    const unpriced = reportedUsage(
      { tokensIn: 1, tokensCached: 2, tokensOut: 3 },
      'unpriced',
      '2026-12-21',
    );
    expect(parseMarker({ id: 4, createdAt: AT, body: bodyOf(unpriced) })).toMatchObject({
      tokens: 6,
      cost: 'unpriced',
      usage: 'reported',
    });
    const gap = gapUsage('no-telemetry', '2026-12-21');
    expect(parseMarker({ id: 5, createdAt: AT, body: bodyOf(gap) })).toMatchObject({
      tokens: 'unknown',
      tokensIn: 'unknown',
      cost: 'unknown',
      usage: 'no-telemetry',
    });
  });

  it('[ADMK-21] drops a new field that does not parse and keeps the marker (invalid)', () => {
    const parsed = parseMarker({
      id: 3,
      createdAt: AT,
      body: `${OLD_LINE} tokens-in=abc usage=bogus tokens-out=7`,
    });
    expect(parsed).toMatchObject({ kind: 'trace', tokens: 5, tokensOut: 7 });
    expect(parsed !== undefined && 'tokensIn' in parsed).toBe(false);
    expect(parsed !== undefined && 'usage' in parsed).toBe(false);
  });

  it('[ADMK-22] skips a field that it does not know and still refuses an empty cost (exceptional)', () => {
    expect(parseMarker({ id: 3, createdAt: AT, body: `${OLD_LINE} foo=1` })).toMatchObject({
      kind: 'trace',
      cost: 0,
    });
    expect(
      parseMarker({ id: 3, createdAt: AT, body: OLD_LINE.replace('cost=0', 'cost=') }),
    ).toBeUndefined();
    expect(
      parseMarker({ id: 3, createdAt: AT, body: OLD_LINE.replace('cost=0', 'cost=nope') }),
    ).toBeUndefined();
  });

  it('[ADMK-30] prints one unpriced line after the read line for the models with no price, and no line when every model has a price (valid)', () => {
    const side = reportedUsage({ tokensIn: 1, tokensCached: 2, tokensOut: 3 }, 0.5, '2026-12-21', [
      { model: 'codex-auto-review', tokens: 40 },
      { model: 'x-model', tokens: 11 },
    ]);
    expect(bodyOf(side).split('\n')).toStrictEqual([
      `TRACE worker=${AGENT} model=claude-sonnet-5-5 run=${RUN} outcome=handed-off off-path=0 tokens=6 tokens-in=1 tokens-cached=2 tokens-out=3 cost=0.5000 price=2026-12-21 usage=reported`,
      'read: common-knowledge/tracker/markers.md',
      'unpriced: codex-auto-review:40,x-model:11',
    ]);
    expect(bodyOf().split('\n')).toHaveLength(2);
  });
});
