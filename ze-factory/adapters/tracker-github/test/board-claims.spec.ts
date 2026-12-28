import { describe, expect, it } from '@rstest/core';
import { err, ok, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { boardClaimsKey, openCache } from '@better-effect/tools-pick';
import type { Cache, GhFailure, StoredValue } from '@better-effect/tools-pick';
import { GitError } from '@better-effect/zf-model';
import { GH_BOARD_CLIENT } from '../src/board-source.ts';
import { CLAIM_PATTERN, gitClaimsBoard } from '../src/index.ts';
import type { RemoteRefs } from '../src/index.ts';

const REPOSITORY = 'octo/repo';
const KEY = boardClaimsKey(REPOSITORY);
const MAX_AGE = 1000;

function memoryCache(): Cache {
  const kept = new Map<string, StoredValue>();
  return openCache(
    {
      read: (key) => kept.get(key),
      write: (key, value, writtenAt) => {
        kept.set(key, { value, writtenAt });
      },
      lock: () => true,
      lockedAt: () => undefined,
      unlock: () => undefined,
    },
    false,
  );
}

function rigOf(remoteRefs: RemoteRefs): {
  readonly cache: Cache;
  readonly api: { calls: number };
  readonly load: () => Op<string, GhFailure>;
} {
  const api = { calls: 0 };
  const inner = memoryCache();
  const client = gitClaimsBoard(REPOSITORY, remoteRefs, {
    ...GH_BOARD_CLIENT,
    openCache: () => inner,
  });
  const load = (): Op<string, GhFailure> => async () => {
    api.calls += 1;
    return Promise.resolve(ok('from the api'));
  };
  return { cache: client.openCache(), api, load };
}

async function read(rig: ReturnType<typeof rigOf>, key: string): Promise<string> {
  const result = await run(rig.cache.remember(key, MAX_AGE, rig.load));
  return result.kind === 'ok' ? result.value : result.kind;
}

describe('board claims by git: unit tests generated from this BDD description: Given a board client whose claim list comes from git, When the board reads the claim refs, Then git lists them once for the age of the cache and no API call is made (BCG-01), each other key of the board loads as before (BCG-02), and a list that git cannot read comes from the API (BCG-03)', () => {
  it('[BCG-01] the claim list comes from one git read in the form of the API answer, and a second read takes the kept list (valid)', async () => {
    const asked: string[] = [];
    const rig = rigOf((pattern) => async () => {
      asked.push(pattern);
      return Promise.resolve(ok(['refs/heads/claim/plan-1', 'refs/heads/claim/red-2']));
    });
    expect(await read(rig, KEY)).toBe('refs/heads/claim/plan-1\nrefs/heads/claim/red-2');
    expect(await read(rig, KEY)).toBe('refs/heads/claim/plan-1\nrefs/heads/claim/red-2');
    expect(asked).toStrictEqual([CLAIM_PATTERN]);
    expect(rig.api.calls).toBe(0);
  });

  it('[BCG-02] another key of the board, also the claims of another repository, loads from the API (invalid)', async () => {
    const rig = rigOf(() => async () => Promise.resolve(ok([])));
    expect(await read(rig, `${REPOSITORY}/board-issues`)).toBe('from the api');
    expect(await read(rig, boardClaimsKey('octo/other'))).toBe('from the api');
    expect(rig.api.calls).toBe(2);
  });

  it('[BCG-03] a git read that fails gives the list of the API (exceptional)', async () => {
    const error = new GitError({ message: 'git ls-remote: away', args: [], stderr: '' });
    const rig = rigOf(() => async () => Promise.resolve(err(error)));
    expect(await read(rig, KEY)).toBe('from the api');
    expect(rig.api.calls).toBe(1);
  });
});
