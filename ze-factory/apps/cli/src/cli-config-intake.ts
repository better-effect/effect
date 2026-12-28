import { isBoolean, isNumber, isRecord } from '@better-effect/kernel/guards';
import { DEFAULT_INTAKE } from '@better-effect/zf-model';
import type { IntakeConfig } from '@better-effect/zf-model';

function flagIn(
  section: Record<string, unknown>,
  key: 'runnerTakes' | 'skipIdlePass',
  problems: string[],
): boolean {
  if (!Object.hasOwn(section, key)) return DEFAULT_INTAKE[key];
  const found = section[key];
  if (isBoolean(found)) return found;
  problems.push(`intake.${key}`);
  return DEFAULT_INTAKE[key];
}

function batchIn(
  section: Record<string, unknown>,
  problems: string[],
): { readonly batch?: number } {
  if (!Object.hasOwn(section, 'batch')) return {};
  const { batch } = section;
  if (isNumber(batch) && Number.isInteger(batch) && batch >= 0) return { batch };
  problems.push('intake.batch');
  return {};
}

const NEW_KEYS = Object.freeze(['setsKinds', 'readsOnce', 'clearsEvents'] as const);
function newKeysIn(section: Record<string, unknown>, problems: string[]) {
  return Object.fromEntries(
    NEW_KEYS.flatMap((key) => {
      if (!Object.hasOwn(section, key)) return [];
      const found = section[key];
      if (isBoolean(found)) return [[key, found]];
      problems.push(`intake.${key}`);
      return [];
    }),
  );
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
    ...batchIn(section, problems),
    ...newKeysIn(section, problems),
  };
}
