import { describe, expect, it } from '@rstest/core';
import { boundedEvidence, withoutTokens } from '../src/index.ts';

const tail = 'd'.repeat(16);
const jwtHead = `eyJ${'a'.repeat(20)}`;
const shapes = [
  `ghp_${'a'.repeat(24)}`,
  `github_pat_${'a'.repeat(22)}`,
  `sk-ant-${'a'.repeat(24)}`,
  `xai-${'a'.repeat(24)}`,
  `${jwtHead}.${'b'.repeat(20)}.${'c'.repeat(10)}`,
  `ghs_1234567_${jwtHead}`,
];

describe('probe of round 3', () => {
  it('masks the tail of a split token in the log and in the evidence', () => {
    const texts = shapes.flatMap((shape) =>
      ['\n', '\t', '\r', '\u001b'].map((control) => `${shape}${control}${tail} end`),
    );
    expect(texts.map((text) => withoutTokens(text, '***'))).toStrictEqual(
      texts.map(() => '*** end'),
    );
    expect(texts.map((text) => boundedEvidence(text))).toStrictEqual(
      texts.map(() => '[token] end'),
    );
  });

  it('masks a split inside a JWT and a second token right after a first one', () => {
    const texts = [
      `${jwtHead}\n${'a'.repeat(9)}.${'b'.repeat(20)}.${'c'.repeat(10)} end`,
      `${jwtHead}.${'b'.repeat(5)}\n${'b'.repeat(15)}.${'c'.repeat(10)} end`,
      `${jwtHead}\n.${'b'.repeat(20)}.${'c'.repeat(10)} end`,
      `github_pat_${'a'.repeat(22)}\nsk-ant-${'b'.repeat(40)} end`,
      `sk-ant-${'b'.repeat(40)}\n${jwtHead}.${'b'.repeat(20)}.${'c'.repeat(10)} end`,
      `${jwtHead}.${'b'.repeat(20)}.${'c'.repeat(10)}\n${jwtHead}.${'b'.repeat(20)}.${'c'.repeat(10)} end`,
    ];
    const results = texts.map((text) => withoutTokens(text, '***'));
    for (const result of results) expect(result).toMatch(/^(?:\*\*\*\n?){1,2} end$/u);
  });

  it('keeps the next secret masked and the safe texts as they are', () => {
    const token = `ghp_${'a'.repeat(36)}`;
    const secret = 's'.repeat(24);
    expect(boundedEvidence(`${token}\nMY_API_KEY=${secret}`)).toBe('[token]MY_API_KEY=[token]');
    expect(boundedEvidence(`${token}\nBearer ${secret}`)).toBe('[token]Bearer [token]');
    const safe = [
      'refs/heads/highs_and_lows_of_the_month',
      'refs/heads/right_to_left_text_rendering',
      'disk-low-on-the-machine-of-the-worker',
      'export GH_TOKEN=$(gh auth token), then run pick again.',
      'gate.token.spec.ts reads env.GH_TOKEN, tokens=1200',
    ];
    expect(safe.map((text) => withoutTokens(text, '***'))).toStrictEqual(safe);
  });

  it('stays fast on hostile texts', () => {
    const units = ['x-', 'eyJ-', '://a:', 'sk-', 'ghp_', 'eyJaaaaaaaa\n', 'a\n', 'ghp_\n'];
    for (const unit of units) {
      const text = unit.repeat(Math.ceil(60_000 / unit.length));
      const from = performance.now();
      withoutTokens(text, '***');
      expect({ unit, fast: performance.now() - from < 2000 }).toStrictEqual({ unit, fast: true });
    }
  });
});
