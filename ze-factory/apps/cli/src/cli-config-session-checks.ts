import { isBoolean, propertyOf } from '@better-effect/kernel/guards';
import { DEFAULT_SESSION_CHECKS } from '@better-effect/zf-model';
import type { SessionChecksConfig } from '@better-effect/zf-model';
import { namesIn } from './cli-config-names.ts';
import { sectionRecordIn } from './cli-config-section.ts';
import { wholeIn } from './cli-config-tuning.ts';

const KEY = 'sessionChecks';

export function sessionChecksIn(
  root: unknown,
  problems: string[],
): { readonly sessionChecks?: SessionChecksConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  const enabled = Object.hasOwn(section, 'enabled')
    ? propertyOf(section, 'enabled', isBoolean)
    : DEFAULT_SESSION_CHECKS.enabled;
  const width = wholeIn(section, 'width', DEFAULT_SESSION_CHECKS.width);
  const command = namesIn(section, 'command', DEFAULT_SESSION_CHECKS.command);
  if (enabled === undefined) problems.push(`${KEY}.enabled`);
  if (width === undefined) problems.push(`${KEY}.width`);
  if (command === undefined) problems.push(`${KEY}.command`);
  return {
    sessionChecks: {
      enabled: enabled ?? DEFAULT_SESSION_CHECKS.enabled,
      width: width ?? DEFAULT_SESSION_CHECKS.width,
      command: command ?? DEFAULT_SESSION_CHECKS.command,
    },
  };
}
