import { isArray, isRecord, isString } from '@better-effect/kernel/guards';
import { gateLanesProblem } from '@better-effect/zf-model';
import type { GateLanesConfig } from '@better-effect/zf-model';

const KEY = 'gateLanes';

function lanesOf(found: unknown): GateLanesConfig | undefined {
  if (!isArray(found)) return undefined;
  const lanes = found.flatMap((lane) =>
    isArray(lane) && lane.length > 0 && lane.every(isString) ? [lane] : [],
  );
  return lanes.length === found.length ? lanes : undefined;
}

export function gateLanesIn(
  root: unknown,
  problems: string[],
): { readonly gateLanes?: GateLanesConfig } {
  if (!isRecord(root) || !Object.hasOwn(root, KEY)) return {};
  const lanes = lanesOf(root[KEY]);
  const problem = lanes === undefined ? 'needs lists of gate names' : gateLanesProblem(lanes);
  if (lanes !== undefined && problem === undefined) return { gateLanes: lanes };
  problems.push(`${KEY} (${String(problem)})`);
  return {};
}
