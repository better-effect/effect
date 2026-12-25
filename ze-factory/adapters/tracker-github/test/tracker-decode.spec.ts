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

async function failureOf(
  stderr: string,
  call: { readonly args: readonly string[]; readonly write: boolean } = {
    args: ['api', 'x'],
    write: false,
  },
): Promise<TrackerError | undefined> {
  const gh = runnerOf({
    command: ['gh'],
    bodyFolder: '/tmp/none',
    exec: execAnswering(stderr),
    timeout: 1000,
  });
  const result: Result<string, TrackerError> = await run(
    gh(call.args, { write: call.write }),
    {},
    { clock: fakeClock({ now: NOW, sleep: 'virtual' }) },
  );
  return result.kind === 'failure' ? result.error : undefined;
}

describe('tracker decode: unit tests generated from this BDD description: Given the text of a failed gh call, When the class and the retry time are read, Then an abuse detection 403 is rate-limited, a plain 403 is permission-denied, a retry-after or a rate limit reset in the text gives the wait in milliseconds, and no number gives none (ADTG-41 to ADTG-45). Given a write whose text says that a label was not found, Then the class is invalid-transition, a read with the same text stays unrecognized, an unknown write error stays ambiguous-write, and the message of the error keeps the text of gh when the arguments are long (ADTG-46 to ADTG-49)', () => {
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

  it('[ADTG-46] a write that says a label was not found is a definite refusal, invalid-transition (valid)', () => {
    expect(classOf(answer("could not add label: 'scope:ai-sdlc' not found"), true)).toBe(
      'invalid-transition',
    );
    expect(classOf(answer("gh: Could not add label: 'a' not found"), true)).toBe(
      'invalid-transition',
    );
  });

  it('[ADTG-47] the same text on a read stays unrecognized (invalid)', () => {
    expect(classOf(answer("could not add label: 'scope:ai-sdlc' not found"), false)).toBe(
      'unrecognized',
    );
  });

  it('[ADTG-48] an unknown write error and a label text that does not say not found stay ambiguous-write (exceptional)', () => {
    expect(classOf(answer('something went wrong'), true)).toBe('ambiguous-write');
    expect(classOf(answer("could not add label: 'a' is archived"), true)).toBe('ambiguous-write');
    expect(classOf(answer(''), true)).toBe('ambiguous-write');
  });

  it('[ADTG-NET-01] [regression] a gh call that cannot connect is an outage for a read and for a write, and an answer that is lost after the connection is an outage for a read and ambiguous for a write (valid, exceptional)', () => {
    const dial =
      'gh issue list -R o/r: Post "https://api.github.com/graphql": dial tcp 140.82.121.6:443: i/o timeout';
    const unreachable = [
      dial,
      'Get "https://api.github.com/repos/o/r": dial tcp: lookup api.github.com: no such host',
      'dial tcp 140.82.121.6:443: connect: connection refused',
      'dial tcp 140.82.121.6:443: connect: network is unreachable',
    ];
    for (const text of unreachable) {
      expect(classOf(answer(text), false)).toBe('outage');
      expect(classOf(answer(text), true)).toBe('outage');
    }
    const lost = [
      'read tcp 10.0.0.2:5555->140.82.121.6:443: i/o timeout',
      'Post "https://api.github.com/graphql": context deadline exceeded',
      'Post "https://api.github.com/graphql": unexpected EOF',
    ];
    for (const text of lost) {
      expect(classOf(answer(text), false)).toBe('outage');
      expect(classOf(answer(text), true)).toBe('ambiguous-write');
    }
    expect(classOf(answer('gh: something else'), false)).toBe('unrecognized');
  });

  it('[ADTG-49] the message of a failed write keeps the first line of gh when the arguments are long, and stays within 300 characters (valid, exceptional)', async () => {
    const title = 'a very long title '.repeat(30);
    const failed = await failureOf("could not add label: 'scope:ai-sdlc' not found\nsecond line", {
      args: ['issue', 'create', '--title', title, '--label', 'priority:P2,scope:ai-sdlc'],
      write: true,
    });
    expect(failed?.class).toBe('invalid-transition');
    expect(failed?.message.length).toBeLessThanOrEqual(300);
    expect(failed?.message.endsWith(": could not add label: 'scope:ai-sdlc' not found")).toBe(true);
    expect(failed?.message).not.toContain('second line');
    const wide = await failureOf('x'.repeat(900), { args: ['api', 'y'], write: true });
    expect(wide?.message.length).toBeLessThanOrEqual(300);
  });
});
