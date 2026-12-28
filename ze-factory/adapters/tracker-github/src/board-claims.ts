import { map, orElse } from '@better-effect/core';
import { boardClaimsKey } from '@better-effect/tools-pick';
import type { Cache } from '@better-effect/tools-pick';
import { GH_BOARD_CLIENT } from './board-source.ts';
import type { BoardClient } from './board-source.ts';
import { CLAIM_PATTERN } from './github-claim-refs.ts';
import type { RemoteRefs } from './github-claim-refs.ts';

function claimsByGit(cache: Cache, key: string, remoteRefs: RemoteRefs): Cache {
  return {
    ...cache,
    remember: (asked, maxAge, load, fresh) => {
      const listed: typeof load = () =>
        orElse(
          map(remoteRefs(CLAIM_PATTERN), (refs) => refs.join('\n')),
          load,
        );
      return cache.remember(asked, maxAge, asked === key ? listed : load, fresh);
    },
  };
}

export function gitClaimsBoard(
  repository: string,
  remoteRefs: RemoteRefs,
  client: BoardClient = GH_BOARD_CLIENT,
): BoardClient {
  const key = boardClaimsKey(repository);
  return { ...client, openCache: () => claimsByGit(client.openCache(), key, remoteRefs) };
}
