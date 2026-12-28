import { DEFAULT_CLAIMS } from '@better-effect/zf-model';
import type { ClaimsConfig, GithubConfig } from '@better-effect/zf-model';
import type { GitPort, Log } from '@better-effect/zf-ports';
import { gitClaimsBoard } from '@better-effect/zf-tracker-github';
import type { BoardClient, TrackerInput } from '@better-effect/zf-tracker-github';

export type ClaimRefsParts = Pick<
  TrackerInput,
  'remoteRefs' | 'claimRefs' | 'restAssign' | 'questionScan'
>;

export interface ClaimRefsWiring {
  readonly tracker: ClaimRefsParts;
  readonly board: BoardClient | undefined;
}

function githubParts(
  github: GithubConfig | undefined,
): Pick<ClaimRefsParts, 'restAssign' | 'questionScan'> {
  const { writes, questionScan } = github ?? {};
  return {
    ...(writes === 'http' ? { restAssign: true } : {}),
    ...(questionScan === undefined ? {} : { questionScan }),
  };
}

export function claimRefsWiring(input: {
  readonly claims: ClaimsConfig | undefined;
  readonly github?: GithubConfig | undefined;
  readonly repository: string;
  readonly git: Pick<GitPort, 'remoteRefs' | 'createRemoteRef' | 'deleteRemoteRef'>;
  readonly log: Pick<Log, 'event'>;
}): ClaimRefsWiring {
  const { git, log } = input;
  const { refsBy, createBy = refsBy } = input.claims ?? DEFAULT_CLAIMS;
  const { remoteRefs } = git;
  return {
    tracker: {
      remoteRefs,
      ...githubParts(input.github),
      claimRefs: {
        ...(refsBy === 'git' ? { git } : {}),
        ...(createBy === 'api' && refsBy === 'git' ? { createsByAPI: true } : {}),
        note: (note) => {
          log.event({ event: 'claim-ref', detail: { ...note } });
        },
      },
    },
    board: refsBy === 'git' ? gitClaimsBoard(input.repository, remoteRefs) : undefined,
  };
}
