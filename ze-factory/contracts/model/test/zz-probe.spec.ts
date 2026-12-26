import { describe, expect, it } from '@rstest/core';
import { boundedEvidence, withoutTokens } from '../src/index.ts';

const s = 'qwertyuiopas';
const model = `sk-ant-${'b'.repeat(40)}`;
const aws = `AKIA${'A1'.repeat(8)}`;
const jwt = `eyJ${'a'.repeat(12)}.eyJ${'b'.repeat(12)}.${'c'.repeat(12)}`;
const ghp = `ghp_${'a'.repeat(36)}`;
const esc = '\u001b';

describe('throwaway probe of the review findings, removed before the commit', () => {
  it('[PROBE-01] evidence masks a secret that starts a line (invalid)', () => {
    expect([
      boundedEvidence(`exit 1\nMY_API_KEY=${s}`),
      boundedEvidence(`exit 1\n${model}`),
      boundedEvidence(`exit 1\n${aws}`),
      boundedEvidence(`exit 1\n${jwt}`),
      boundedEvidence(`exit 1\nx-api-key: ${s}`),
      boundedEvidence(`exit 1\nAuthorization: Bearer ${s}${s}`),
      boundedEvidence(`ghp_${'a'.repeat(10)}\u0001${'a'.repeat(26)}`),
      boundedEvidence(`ghp_${'a'.repeat(24)}\u0000${'a'.repeat(12)}`),
    ]).toStrictEqual([
      'exit 1MY_API_KEY=[token]',
      'exit 1[token]',
      'exit 1[token]',
      'exit 1[token]',
      'exit 1x-api-key: [token]',
      'exit 1Authorization: Bearer [token]',
      '[token]',
      '[token]',
    ]);
  });

  it('[PROBE-02] the forms that were masked in part (invalid)', () => {
    expect(
      [
        `MY_SECRET="first\n${s}"`,
        `https://x:ab'${s}@h.example/r`,
        `https://x:ab@${s}@h.example/r`,
        `X-API-KEY: ${s}`,
        `AUTHORIZATION: ${s}`,
        `${esc}[31m${model}`,
        `${esc}[31m${aws}`,
        `${esc}[31m${jwt}`,
        `${esc}[31mMY_API_KEY=${s}`,
        `${esc}[31mx-api-key: ${s}`,
        `12${ghp}`,
        `${esc}[31m${ghp}`,
        String.raw`exit\n${model}`,
      ].map((text) => withoutTokens(text, '***')),
    ).toStrictEqual([
      'MY_SECRET="***"',
      'https://x:***@h.example/r',
      'https://x:***@h.example/r',
      'X-API-KEY: ***',
      'AUTHORIZATION: ***',
      `${esc}[31m***`,
      `${esc}[31m***`,
      `${esc}[31m***`,
      `${esc}[31mMY_API_KEY=***`,
      `${esc}[31mx-api-key: ***`,
      '12***',
      `${esc}[31m***`,
      String.raw`exit\n***`,
    ]);
  });

  it('[PROBE-03] harmless texts stay (valid)', () => {
    const texts = [
      'refs/heads/right_to_left_text_rendering',
      'highlight_the_selected_row_of_the_table',
      'task-runner-of-the-long-running-jobs',
      '{"url":"https://localhost:3000","owner":"a@b.example"}',
    ];
    expect(texts.map((text) => withoutTokens(text, '***'))).toStrictEqual(texts);
  });

  it('[PROBE-04] a long text with many starts takes under 500 ms (exceptional)', () => {
    for (const piece of ['x-', 'eyJ-', 'A_', '://a:', 'TOKEN="']) {
      const text = piece.repeat(Math.ceil(60_000 / piece.length));
      const began = performance.now();
      withoutTokens(text, '***');
      expect(performance.now() - began).toBeLessThan(500);
    }
  });
});
