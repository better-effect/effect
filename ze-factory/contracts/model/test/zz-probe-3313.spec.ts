import { describe, expect, it } from '@rstest/core';

import { boundedEvidence } from '../src/hold-record.ts';
import { withoutTokens } from '../src/token-text.ts';

const secret = 'q'.repeat(12);
const log = (text: string): string => withoutTokens(text, '***');
const ghp = (length: number): string => `ghp_${'a'.repeat(length)}`;

describe('probe of review round 2 of #3313', () => {
  it('[PROBE-1] bare names', () => {
    expect([
      log(`run with PASSWORD=${secret} set`),
      log(`run with TOKEN=${secret} set`),
      log(`run with SECRET=${secret} set`),
      log(`export PASSWORD="${secret}" set`),
      boundedEvidence(`run with PASSWORD=${secret} set`),
      log('export GH_TOKEN=$(gh auth token), then run pick again.'),
      log('round=3 KEY=value key=value'),
    ]).toStrictEqual([
      'run with PASSWORD=*** set',
      'run with TOKEN=*** set',
      'run with SECRET=*** set',
      'export PASSWORD="***" set',
      'run with PASSWORD=[token] set',
      'export GH_TOKEN=$(gh auth token), then run pick again.',
      'round=3 KEY=value key=value',
    ]);
  });

  it('[PROBE-2] refs stay, tokens after a digit, a colour code or a break are masked', () => {
    expect([
      log('refs/heads/highs_and_lows_of_the_month'),
      log('refs/heads/right_to_left_text_rendering'),
      log('highlight_the_selected_row_of_the_table'),
      log(`7${ghp(36)}`),
      log(`\u001b[31m${ghp(36)}`),
      log(String.raw`a\n${ghp(36)}`),
      log(`word\u0000${ghp(36)}`),
      boundedEvidence(`word\u0000${ghp(36)}`),
      boundedEvidence(`word\n${ghp(10)}\n${'b'.repeat(20)}`),
    ]).toStrictEqual([
      'refs/heads/highs_and_lows_of_the_month',
      'refs/heads/right_to_left_text_rendering',
      'highlight_the_selected_row_of_the_table',
      '7***',
      '\u001b[31m***',
      String.raw`a\n***`,
      'word***',
      'word[token]',
      'word[token]',
    ]);
  });

  it('[PROBE-3] split GitHub tokens in the evidence', () => {
    const app = `ghs_1234567_eyJ${'f'.repeat(20)}\n${'f'.repeat(8)}.${'g'.repeat(20)}.${'h'.repeat(20)}`;
    expect([
      boundedEvidence(`${ghp(24)}\n${'b'.repeat(12)} end`),
      boundedEvidence(`${ghp(24)}\t${'b'.repeat(12)} end`),
      boundedEvidence(`${ghp(24)}\u001b${'b'.repeat(12)} end`),
      boundedEvidence(`${ghp(10)}\u0000${'b'.repeat(26)} end`),
      boundedEvidence(`${app} end`),
      boundedEvidence(`${ghp(36)}\nMY_API_KEY=${secret}`),
      boundedEvidence(`${ghp(36)}\nBearer ${'d'.repeat(24)}`),
      boundedEvidence(`${ghp(36)}\nx-api-key: ${secret}`),
      boundedEvidence(`${ghp(36)}\nAuthorization: Bearer ${'d'.repeat(24)}`),
      boundedEvidence(`${ghp(36)}\nhttps://x:${secret}@h.example/r`),
    ]).toStrictEqual([
      '[token] end',
      '[token] end',
      '[token] end',
      '[token] end',
      '[token] end',
      '[token]MY_API_KEY=[token]',
      '[token]Bearer [token]',
      '[token]x-api-key: [token]',
      '[token]Authorization: Bearer [token]',
      '[token]https://x:[token]@h.example/r',
    ]);
  });

  it('[PROBE-4] the five texts of finding 1 of round 1 stay masked', () => {
    const jwt = `eyJ${'a'.repeat(12)}.${'b'.repeat(12)}.${'c'.repeat(12)}`;
    expect([
      boundedEvidence(`exit 1\nMY_API_KEY=${secret}`),
      boundedEvidence(`exit 1\nsk-ant-${'b'.repeat(40)}`),
      boundedEvidence(`exit 1\nAKIA${'A'.repeat(16)}`),
      boundedEvidence(`exit 1\n${jwt}`),
      boundedEvidence(`exit 1\nx-api-key: ${secret}`),
    ]).toStrictEqual([
      'exit 1MY_API_KEY=[token]',
      'exit 1[token]',
      'exit 1[token]',
      'exit 1[token]',
      'exit 1x-api-key: [token]',
    ]);
  });

  it('[PROBE-5] long hostile texts stay fast', () => {
    const texts = [
      'ghp_'.repeat(15_000),
      `${ghp(30)}${'\nx'.repeat(30_000)}`,
      'ghp_\n'.repeat(12_000),
      `${ghp(30)}\n${'x-'.repeat(30_000)}`,
    ];
    const started = Date.now();
    for (const text of texts) boundedEvidence(text);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});
