import { isBoolean, isRecord } from '@better-effect/kernel/guards';
import { DEFAULT_STATE_FILE } from '@better-effect/zf-model';
import type { StateFileConfig } from '@better-effect/zf-model';

export function stateFileIn(
  root: Record<string, unknown>,
  problems: string[],
): { readonly stateFile?: StateFileConfig } {
  if (!Object.hasOwn(root, 'stateFile')) return {};
  const section = root['stateFile'];
  if (!isRecord(section)) {
    problems.push('stateFile');
    return {};
  }
  const { offLoop = DEFAULT_STATE_FILE.offLoop } = section;
  if (isBoolean(offLoop)) return { stateFile: { offLoop } };
  problems.push('stateFile.offLoop');
  return {};
}
