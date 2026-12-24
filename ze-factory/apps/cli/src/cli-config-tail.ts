import { isBoolean, isRecord } from '@better-effect/kernel/guards';
import { DEFAULT_FINISH_TAIL } from '@better-effect/zf-model';
import type { FinishTailConfig } from '@better-effect/zf-model';

export function finishTailIn(
  root: Record<string, unknown>,
  problems: string[],
): { readonly finishTail?: FinishTailConfig } {
  if (!Object.hasOwn(root, 'finishTail')) return {};
  const section = root['finishTail'];
  if (!isRecord(section)) {
    problems.push('finishTail');
    return {};
  }
  if (!Object.hasOwn(section, 'detach')) return { finishTail: DEFAULT_FINISH_TAIL };
  const detach = section['detach'];
  if (!isBoolean(detach)) {
    problems.push('finishTail.detach');
    return {};
  }
  return { finishTail: { detach } };
}
