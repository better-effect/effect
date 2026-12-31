import {
  SAMPLE_ISSUE,
  SAMPLE_RUN,
  SAMPLE_RUN_DIR,
  SAMPLE_SLOT,
  sampleSnapshot,
} from '@better-effect/zf-testkit';
import type { Claimed } from '../claim-types.ts';

export function sampleClaimed(patch: Partial<Claimed> = {}): Claimed {
  return {
    slot: SAMPLE_SLOT,
    runId: SAMPLE_RUN,
    runDir: SAMPLE_RUN_DIR,
    issue: SAMPLE_ISSUE,
    state: 'plan',
    pull: undefined,
    claimRef: `claim/plan-${String(SAMPLE_ISSUE)}`,
    claimCommentId: 1000,
    snapshot: sampleSnapshot(),
    independence: null,
    continues: undefined,
    ...patch,
  };
}
