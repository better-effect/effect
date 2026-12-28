import { LOCAL_GATE_NAMES } from './local-gates.ts';

export type GateLanesConfig = readonly (readonly string[])[];

const FIRST_GATE = 'clean-tree';

export function gateLanesProblem(lanes: GateLanesConfig): string | undefined {
  const known = new Set(Object.values(LOCAL_GATE_NAMES).flat());
  const names = lanes.flat();
  const unknown = names.find((name) => !known.has(name));
  if (unknown !== undefined) return `no stage has a gate ${unknown}`;
  if (names.includes(FIRST_GATE)) return `${FIRST_GATE} runs before every lane`;
  const twice = names.find((name, at) => names.indexOf(name) !== at);
  return twice === undefined ? undefined : `${twice} is in the lanes twice`;
}
