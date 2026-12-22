import { describe, expect, it } from '@rstest/core';
import { fakeClock, op, run } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import type { TrackerError } from '@better-effect/zf-model';
import type { Exec } from '@better-effect/zf-ports';
import { classOf, retryAfterMsOf } from '../src/index.ts';
import { runnerOf } from '../src/tracker-run.ts';

const NOW = 1_800_000_000_000;

function answer(stderr: string): { code: number; stdout: string; stderr: string } {
  return { code: 1, stdout: '', stderr };
}

function execAnswering(stderr: string): Exec {
  return () => op('answering-exec')(async () => Promise.resolve(answer(stderr)));
}

async function failureOf(stderr: string): Promise<TrackerError | undefined> {
  const gh = runnerOf({
    command: ['gh'],
    bodyFolder: '/tmp/none',
    exec: execAnswering(stderr),
    timeout: 1000,
  });
  const result: Result<string, TrackerError> = await run(
    gh(['api', 'x'], { write: false }),
    {},
    { clock: fakeClock({ now: NOW, sleep: 'virtual' }) },
  );
  return result.kind === 'failure' ? result.error : undefined;
}

describe('tracker decode: unit tests generated from this BDD description: Given the text of a failed gh call, When the class and the retry time are read, Then an abuse detection 403 is rate-limited, a plain 403 is permission-denied, a retry-after or a rate limit reset in the text gives the wait in milliseconds, and no number gives none', () => {
  it('[ADTG-41] a 403 that names the abuse detection or a secondary rate limit is rate-limited (valid)', () => {
    expect(
      classOf(answer('gh: You have triggered an abuse detection mechanism (HTTP 403)'), false),
    ).toBe('rate-limited');
    expect(classOf(answer('gh: secondary rate limit exceeded (HTTP 403)'), true)).toBe(
      'rate-limited',
    );
  });

  it('[ADTG-42] a plain 403 with no rate text stays permission-denied (invalid)', () => {
    expect(classOf(answer('gh: Resource not accessible by integration (HTTP 403)'), false)).toBe(
      'permission-denied',
    );
  });

  it('[ADTG-43] retry-after seconds and the rate limit reset give the wait in milliseconds, and retry-after wins (valid)', () => {
    expect(retryAfterMsOf('HTTP 403\nretry-after: 30', NOW)).toBe(30_000);
    expect(retryAfterMsOf('Retry-After 5', NOW)).toBe(5000);
    const reset = String(NOW / 1000 + 90);
    expect(retryAfterMsOf(`x-ratelimit-reset: ${reset}`, NOW)).toBe(90_000);
    expect(retryAfterMsOf(`retry-after: 7\nx-ratelimit-reset: ${reset}`, NOW)).toBe(7000);
  });

  it('[ADTG-44] a text with no number, a zero retry-after and a reset in the past give no wait (invalid, exceptional)', () => {
    expect(retryAfterMsOf('gh: server error (HTTP 502)', NOW)).toBeUndefined();
    expect(retryAfterMsOf('retry-after: 0', NOW)).toBeUndefined();
    expect(retryAfterMsOf(`x-ratelimit-reset: ${String(NOW / 1000 - 10)}`, NOW)).toBeUndefined();
    expect(retryAfterMsOf('retry-after: soon', NOW)).toBeUndefined();
  });

  it('[ADTG-45] a failed call carries the class and the retry time of its text, and a call with none carries no retry time (valid)', async () => {
    const limited = await failureOf('gh: abuse detection (HTTP 403)\nretry-after: 12');
    expect([limited?.class, limited?.retryAfterMs]).toStrictEqual(['rate-limited', 12_000]);
    const plain = await failureOf('gh: not allowed (HTTP 403)');
    expect([plain?.class, plain?.retryAfterMs]).toStrictEqual(['permission-denied', undefined]);
  });
});
