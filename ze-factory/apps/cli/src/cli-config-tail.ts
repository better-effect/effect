import { isBoolean, isRecord } from '@better-effect/kernel/guards';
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
  const flagOf = (key: string): boolean | undefined => {
    if (!Object.hasOwn(section, key)) return false;
    const flag = section[key];
    if (isBoolean(flag)) return flag;
    problems.push(`finishTail.${key}`);
    return undefined;
  };
  const detach = flagOf('detach');
  const scratches = flagOf('scratches');
  if (detach === undefined || scratches === undefined) return {};
  return { finishTail: { detach, ...(scratches ? { scratches } : {}) } };
}
