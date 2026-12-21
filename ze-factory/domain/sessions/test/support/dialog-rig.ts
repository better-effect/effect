import type { Dialog } from '@better-effect/zf-harness-contract/internal/contract.ts';
import { sessionRig } from '../../src/testkit/session-kit.ts';
import type { Rig, RigOptions } from '../../src/testkit/session-kit.ts';

export const TRUST_DIALOGS: readonly Dialog[] = Object.freeze([
  Object.freeze({
    name: 'trust-folder',
    patterns: Object.freeze([/Do you trust the files in this folder/u]),
    keys: Object.freeze(['enter']),
    when: 'start',
  } satisfies Dialog),
  Object.freeze({
    name: 'bypass-warning',
    patterns: Object.freeze([/Bypass Permissions mode/u, /Yes, I accept/u]),
    keys: Object.freeze(['down', 'enter']),
    when: 'start',
  } satisfies Dialog),
]);

export function dialogRig(options: RigOptions = {}): Rig {
  return sessionRig({
    ...options,
    harness: {
      ...options.harness,
      claude: { dialogs: TRUST_DIALOGS, ...options.harness?.['claude'] },
    },
  });
}
