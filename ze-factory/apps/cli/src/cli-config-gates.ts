import { isArray, isRecord, isString } from '@better-effect/kernel/guards';
import { LOCAL_GATE_STAGES, localGatesProblem } from '@better-effect/zf-model';
import type { LocalGatesConfig, LocalGateStage } from '@better-effect/zf-model';

function stageOf(name: string): LocalGateStage | undefined {
  return LOCAL_GATE_STAGES.find((stage) => stage === name);
}

function namesOf(list: unknown): readonly string[] | undefined {
  return isArray(list) && list.length > 0 && list.every(isString) ? list : undefined;
}

function problemOf(stage: LocalGateStage | undefined, names: readonly string[] | undefined) {
  if (stage === undefined) return 'no such stage';
  return names === undefined ? 'needs a list of gate names' : localGatesProblem(stage, names);
}

export function localGatesOf(
  root: unknown,
  problems: string[],
): { readonly localGates?: LocalGatesConfig } {
  if (!isRecord(root) || !Object.hasOwn(root, 'localGates')) return {};
  const section = root['localGates'];
  if (!isRecord(section)) {
    problems.push('localGates');
    return {};
  }
  const lists: { red?: readonly string[]; green?: readonly string[] } = {};
  const before = problems.length;
  for (const [key, list] of Object.entries(section)) {
    const stage = stageOf(key);
    const names = namesOf(list);
    const problem = problemOf(stage, names);
    if (problem !== undefined) problems.push(`localGates.${key} (${problem})`);
    else if (stage !== undefined && names !== undefined) lists[stage] = names;
  }
  return problems.length === before ? { localGates: lists } : {};
}
