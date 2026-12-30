import type { PullSnapshot } from '@better-effect/zf-model';
import { SAMPLE_ISSUE, SAMPLE_REPOSITORY, SAMPLE_SHA } from './fixtures.ts';

export function samplePull(number: number, patch: Partial<PullSnapshot> = {}): PullSnapshot {
  return {
    number,
    title: 'a pull',
    url: `https://github.com/${SAMPLE_REPOSITORY}/pull/${String(number)}`,
    body: `Closes #${String(SAMPLE_ISSUE)}`,
    draft: false,
    state: 'open',
    mergeable: 'MERGEABLE',
    mergeState: 'clean',
    branch: `issue-${String(SAMPLE_ISSUE)}`,
    headSha: SAMPLE_SHA,
    headRepository: SAMPLE_REPOSITORY,
    trusted: true,
    checks: [],
    reviews: [],
    reviewComments: [],
    ...patch,
  };
}
