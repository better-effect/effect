export type LocalGateStage = 'red' | 'green';

export interface LocalGatesConfig {
  readonly red?: readonly string[];
  readonly green?: readonly string[];
}

export const LOCAL_GATE_STAGES: readonly LocalGateStage[] = Object.freeze(['red', 'green']);

export const LOCAL_GATE_NAMES: Readonly<Record<LocalGateStage, readonly string[]>> = Object.freeze({
  red: Object.freeze([
    'clean-tree',
    'has-commits',
    'remote-moved',
    'main-merge',
    'closed-folders',
    'test-ids',
    'red-scope',
    'clean-room',
    'vocabulary',
    'preflight',
    'red-proof',
    'red-lint-types',
    'red-repository',
    'red-coverage',
  ]),
  green: Object.freeze([
    'clean-tree',
    'has-commits',
    'remote-moved',
    'main-merge',
    'closed-folders',
    'frozen-paths',
    'clean-room',
    'vocabulary',
    'lint-types',
    'api-report',
    'green-repository',
    'repo-checks',
    'preflight',
  ]),
});

export const LOCAL_GATES_REQUIRED: readonly string[] = Object.freeze(['clean-tree', 'has-commits']);

const RED_PROOF_GATES: readonly string[] = Object.freeze(['preflight', 'red-proof']);

export function localGatesProblem(
  stage: LocalGateStage,
  names: readonly string[],
): string | undefined {
  const known = LOCAL_GATE_NAMES[stage];
  const unknown = names.find((name) => !known.includes(name));
  if (unknown !== undefined) return `${stage} has no gate ${unknown}`;
  const missing = LOCAL_GATES_REQUIRED.find((name) => !names.includes(name));
  if (missing !== undefined) return `${stage} must keep the gate ${missing}`;
  const proved = stage !== 'red' || RED_PROOF_GATES.some((name) => names.includes(name));
  return proved ? undefined : 'red must keep the gate preflight or red-proof';
}
