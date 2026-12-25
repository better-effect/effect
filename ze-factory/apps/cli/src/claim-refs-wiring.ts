import { DEFAULT_CLAIMS } from '@better-effect/zf-model';
import type { ClaimsConfig } from '@better-effect/zf-model';
import type { GitPort, Log } from '@better-effect/zf-ports';
import { gitClaimsBoard } from '@better-effect/zf-tracker-github';
import type { BoardClient, TrackerInput } from '@better-effect/zf-tracker-github';

export type ClaimRefsParts = Pick<TrackerInput, 'remoteRefs' | 'claimRefs'>;

export interface ClaimRefsWiring {
  readonly tracker: ClaimRefsParts;
  readonly board: BoardClient | undefined;
}

export function claimRefsWiring(input: {
  readonly claims: ClaimsConfig | undefined;
  readonly repository: string;
  readonly git: Pick<GitPort, 'remoteRefs' | 'createRemoteRef' | 'deleteRemoteRef'>;
  readonly log: Pick<Log, 'event'>;
}): ClaimRefsWiring {
  const { git, log } = input;
  const { refsBy } = input.claims ?? DEFAULT_CLAIMS;
  const { remoteRefs } = git;
  return {
    tracker: {
      remoteRefs,
      claimRefs: {
        ...(refsBy === 'git' ? { git } : {}),
        note: (note) => {
          log.event({ event: 'claim-ref', detail: { ...note } });
        },
      },
    },
    board: refsBy === 'git' ? gitClaimsBoard(input.repository, remoteRefs) : undefined,
  };
}
