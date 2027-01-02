import { isBoolean } from '@better-effect/kernel/guards';
import { DEFAULT_GATE_JUDGE } from '@better-effect/zf-model';
import type { GateJudgeConfig } from '@better-effect/zf-model';
import { sectionRecordIn } from './cli-config-section.ts';

const KEY = 'gateJudge';

export function gateJudgeIn(
  root: unknown,
  problems: string[],
): { readonly gateJudge?: GateJudgeConfig } {
  const section = sectionRecordIn(root, KEY, problems);
  if (section === undefined) return {};
  if (!Object.hasOwn(section, 'exact')) return { gateJudge: DEFAULT_GATE_JUDGE };
  const { exact } = section;
  if (isBoolean(exact)) return { gateJudge: { exact } };
  problems.push(`${KEY}.exact`);
  return {};
}
