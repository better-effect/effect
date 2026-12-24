import { NO_DENIED, withoutDenied } from '@better-effect/zf-model';
import type { DeniedVariables, Environment } from '@better-effect/zf-model';

export const EXEC_COLOR_OFF = 'FORCE_COLOR';
export const EXEC_COLOR_CLASH = 'NO_COLOR';

export function environmentOf(
  base: Environment,
  patch: Environment | undefined,
  denied: DeniedVariables = NO_DENIED,
): NodeJS.ProcessEnv {
  const merged: Environment = {
    ...withoutDenied(base, denied),
    ...patch,
    [EXEC_COLOR_OFF]: '0',
    [EXEC_COLOR_CLASH]: undefined,
  };
  return Object.fromEntries(Object.entries(merged).filter(([, value]) => value !== undefined));
}
