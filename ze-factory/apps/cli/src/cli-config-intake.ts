import { isBoolean, isRecord } from '@better-effect/kernel/guards';
import { DEFAULT_INTAKE } from '@better-effect/zf-model';
import type { IntakeConfig } from '@better-effect/zf-model';

function flagIn(
  section: Record<string, unknown>,
  key: keyof IntakeConfig,
  problems: string[],
): boolean {
  if (!Object.hasOwn(section, key)) return DEFAULT_INTAKE[key];
  const found = section[key];
  if (isBoolean(found)) return found;
  problems.push(`intake.${key}`);
  return DEFAULT_INTAKE[key];
}

export function intakeConfigOf(root: unknown, problems: string[]): IntakeConfig {
  if (!isRecord(root) || !Object.hasOwn(root, 'intake')) return DEFAULT_INTAKE;
  const section = root['intake'];
  if (!isRecord(section)) {
    problems.push('intake');
    return DEFAULT_INTAKE;
  }
  return {
    runnerTakes: flagIn(section, 'runnerTakes', problems),
    skipIdlePass: flagIn(section, 'skipIdlePass', problems),
    blockersFirst: flagIn(section, 'blockersFirst', problems),
  };
}
