import type { Dialog } from '@better-effect/zf-harness-contract';
import { sessionRig } from '../../src/testkit/session-kit.ts';
import type { Rig, RigOptions } from '../../src/testkit/session-kit.ts';

export const TRUST_DIALOGS: readonly Dialog[] = Object.freeze([
  Object.freeze({
    name: 'trust-folder',
    patterns: Object.freeze([/Do you trust the files in this folder/u]),
    step: 'Claude Code asks to trust this folder. Do the one-time trust step in ai-sdlc/humans-readme/prerequisites.md.',
    when: 'start',
  } satisfies Dialog),
  Object.freeze({
    name: 'bypass-warning',
    patterns: Object.freeze([/Bypass Permissions mode/u, /Yes, I accept/u]),
    step: 'Claude Code asks to accept the bypass mode. Do the one-time bypass step in ai-sdlc/humans-readme/prerequisites.md.',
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
