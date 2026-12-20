import { CLAUDE_DENIED, CLAUDE_DIALOGS } from '../../../agent-director/src/harness/claude.ts';
import type { HarnessPlugin } from '../../../agent-director/src/harness/contract.ts';
import {
  FAKE_HARNESS_IDS,
  fakeHarness as plainFake,
} from '../../../agent-director/src/harness/fake.ts';
import type { FakeSeed } from '../../../agent-director/src/harness/fake.ts';
import type { HarnessID } from '../../../agent-director/src/model.ts';

export { FAKE_HARNESS_IDS, FAKE_VERSION } from '../../../agent-director/src/harness/fake.ts';
export type {
  FakeHarnessID,
  FakeSeed as HarnessSeed,
} from '../../../agent-director/src/harness/fake.ts';

export function fakeHarness(id: HarnessID, seed: FakeSeed = {}): HarnessPlugin {
  return plainFake(id, {
    ...(id === 'claude' ? { dialogs: CLAUDE_DIALOGS, denied: CLAUDE_DENIED } : {}),
    ...seed,
  });
}

export function fakeHarnesses(
  seeds: Partial<Record<HarnessID, FakeSeed>>,
): readonly HarnessPlugin[] {
  return FAKE_HARNESS_IDS.map((id) => fakeHarness(id, seeds[id]));
}
