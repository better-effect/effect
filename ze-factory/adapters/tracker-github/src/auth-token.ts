import { mapError } from '@better-effect/core';
import type { Op } from '@better-effect/kernel';
import { tokenOf } from '@better-effect/tools-pick';
import { TrackerError } from '@better-effect/zf-model';
import { GH_BOARD_CLIENT } from './board-source.ts';
import type { BoardClient } from './board-source.ts';

export function ghAuthToken(
  env: Readonly<Record<string, string | undefined>>,
  client: Pick<BoardClient, 'readAuth'> = GH_BOARD_CLIENT,
): () => Op<string, TrackerError> {
  return () =>
    mapError(
      tokenOf(env, client.readAuth),
      (failure) =>
        new TrackerError({
          message: `no GitHub token: ${failure.message}`,
          class: 'credentials-lost',
          status: undefined,
          write: false,
        }),
    );
}
