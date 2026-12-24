import { describe, expect, it } from '@rstest/core';
import { err, ok, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { PickError } from '@better-effect/tools-pick';
import type { GhFailure } from '@better-effect/tools-pick';
import { TrackerError } from '@better-effect/zf-model';
import { ghAuthToken } from '../src/auth-token.ts';

const NO_TOKEN = 'no GitHub token. Fix: export GH_TOKEN=$(gh auth token), then run pick again.';

function reading(text: string): { readonly auth: () => Op<string, GhFailure>; reads: number } {
  const state = {
    reads: 0,
    auth: (): Op<string, GhFailure> => {
      state.reads += 1;
      return async () => Promise.resolve(ok(text));
    },
  };
  return state;
}

describe('auth token: unit tests generated from this BDD description: Given the environment of the runner and the gh client, When the director asks the port for the GitHub token, Then the token comes from GH_TOKEN or GITHUB_TOKEN first and from gh auth after that, and a missing or unreadable token fails with a credentials-lost tracker error that names the cause', () => {
  it('[ATK-01] gives the token of the environment and does not call gh (valid)', async () => {
    const source = reading('from-gh');
    const read = await run(ghAuthToken({ GH_TOKEN: ' abc ' }, { readAuth: source.auth })());
    expect(read).toStrictEqual(ok('abc'));
    expect(source.reads).toBe(0);
  });

  it('[ATK-02] gives the token of gh auth when no variable holds one (valid)', async () => {
    const source = reading('from-gh\n');
    const read = await run(ghAuthToken({}, { readAuth: source.auth })());
    expect(read).toStrictEqual(ok('from-gh'));
    expect(source.reads).toBe(1);
  });

  it('[ATK-03] fails with the credentials-lost tracker error when gh cannot be read (invalid)', async () => {
    const failure = new PickError({ message: 'gh auth token: not logged in' });
    const read = await run(
      ghAuthToken({}, { readAuth: () => async () => Promise.resolve(err(failure)) })(),
    );
    expect(read).toStrictEqual({
      kind: 'failure',
      error: new TrackerError({
        message: `no GitHub token: ${NO_TOKEN}`,
        class: 'credentials-lost',
        status: undefined,
        write: false,
      }),
    });
  });

  it('[ATK-04] fails with the no-token message when the token is empty everywhere (exceptional)', async () => {
    const source = reading('  ');
    const read = await run(
      ghAuthToken({ GH_TOKEN: '', GITHUB_TOKEN: '  ' }, { readAuth: source.auth })(),
    );
    expect(read.kind).toBe('failure');
    if (read.kind !== 'failure') return;
    expect(read.error).toBeInstanceOf(TrackerError);
    expect(read.error.message).toBe(`no GitHub token: ${NO_TOKEN}`);
    expect(source.reads).toBe(1);
  });
});
