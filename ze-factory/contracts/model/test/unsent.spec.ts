import { describe, expect, it } from '@rstest/core';
import { err, ok, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { TrackerError } from '../src/errors.ts';
import { afterSent, isUnsent, partSentOf, postOnce } from '../src/unsent.ts';

function errorOf(refused?: TrackerError['refused']): TrackerError {
  return new TrackerError({
    message: 'limit',
    class: 'rate-limited',
    status: undefined,
    write: true,
    retryAfterMs: 5,
    refused,
  });
}

function failing(error: TrackerError): Op<number, TrackerError> {
  return async () => Promise.resolve(err(error));
}

describe('unsent calls: unit tests generated from this BDD description: Given a failure of a tracker call, When it is asked whether the call was sent, Then only a refusal by the lane, a pause or a low budget is unsent (UNS-01), a refusal after an earlier request of the same work is not unsent and keeps its class, its time and its refusal (UNS-02), and a success or a failure of GitHub passes through afterSent as it is (UNS-03); a notice is posted only when no comment has its text yet (UNS-04), and a comment list that cannot be read does not stop the post (UNS-05)', () => {
  it('[UNS-01] a local refusal is unsent, a failure of GitHub and another error are not (valid, invalid)', () => {
    for (const refused of ['lane', 'paused', 'budget-low'] as const) {
      expect(isUnsent(errorOf(refused))).toBe(true);
    }
    expect(isUnsent(errorOf())).toBe(false);
    expect(isUnsent(new Error('lane'))).toBe(false);
  });

  it('[UNS-02] a refusal after a sent request is part sent and keeps the other fields (valid)', async () => {
    const made = await run(afterSent(failing(errorOf('lane'))));
    expect(made).toMatchObject({
      kind: 'failure',
      error: { class: 'rate-limited', retryAfterMs: 5, refused: 'lane', partSent: true },
    });
    expect(isUnsent(made.kind === 'failure' ? made.error : undefined)).toBe(false);
  });

  it('[UNS-03] a success and a failure of GitHub do not change (invalid, exceptional)', async () => {
    const sent = errorOf();
    expect(partSentOf(sent)).toBe(sent);
    const failed = await run(afterSent(failing(sent)));
    expect(failed.kind === 'failure' ? failed.error : undefined).toBe(sent);
    const fine: Op<number, TrackerError> = async () => Promise.resolve(ok(7));
    expect(await run(afterSent(fine))).toStrictEqual({ kind: 'ok', value: 7 });
  });

  it('[UNS-04] a notice is posted only when no comment holds its text (valid, invalid)', async () => {
    const sent: string[] = [];
    const post = async () => {
      sent.push('posted');
      return Promise.resolve(ok(1));
    };
    const list = async () => Promise.resolve(ok([{ body: 'said' }]));
    await run(postOnce(list, post, 'said'));
    await run(postOnce(list, post, 'new'));
    expect(sent).toStrictEqual(['posted']);
  });

  it('[UNS-05] an unread comment list still posts, and a refused post is the failure (exceptional)', async () => {
    const list = async () => Promise.resolve(err(errorOf('paused')));
    const done = await run(postOnce(list, failing(errorOf('lane')), 'text'));
    expect(done).toMatchObject({ kind: 'failure', error: { refused: 'lane' } });
  });
});
