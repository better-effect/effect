import { createHash } from 'node:crypto';
import { isoOf } from '@better-effect/zf-model';
import type { Command } from '@better-effect/zf-model';
import { GATE_COMMANDS } from './gate-parse.ts';
import type { GateName } from './gate-parse.ts';

export interface GatePass {
  readonly gate: GateName;
  readonly config: string;
  readonly head: string;
  readonly content?: string;
  readonly base: string;
  readonly modules: string;
  readonly runner: string;
  readonly passedAt: number;
  readonly issue: number;
  readonly runId: string;
  readonly notes?: readonly string[];
}
export interface PassKey {
  readonly gate: GateName;
  readonly config: string;
  readonly head: string;
  readonly content?: string;
  readonly base: string;
  readonly modules: string;
  readonly runner: string;
}
export interface PassConfigInput {
  readonly cleanRoom?:
    | { readonly clone: string; readonly upstream: string; readonly runID: string }
    | undefined;
  readonly state: 'red' | 'green';
  readonly expectedRedFailures: boolean;
  readonly redFlagUnset?: boolean;
  readonly commands: { readonly preflight: Command; readonly cleanRoom?: Command };
}

export const CACHED_GATES: readonly GateName[] = Object.freeze([
  'api-report',
  'clean-room',
  'red-repository',
  'red-coverage',
  'green-repository',
  'repo-checks',
  'vocabulary',
  'preflight',
  'red-proof',
  'red-lint-types',
  'lint-types',
]);
export const RED_PROOF_KEY: Command = Object.freeze(['red-proof', 'rstest', 'changed-specs']);
export const MAIN_TIP_GATES: readonly GateName[] = Object.freeze(['preflight', 'red-proof']);
const STATE_GATES: readonly GateName[] = Object.freeze(['preflight', 'red-proof']);
export const MAX_PASSES = 300;
export const PASS_MAX_AGE_MS = 1_209_600_000;

export function configHashOf(
  command: Command,
  extra: Readonly<Record<string, string | boolean>> = {},
): string {
  return createHash('sha256')
    .update(JSON.stringify([command, Object.entries(extra)]))
    .digest('hex');
}

export const MODULES_FILE = 'node_modules/.modules.yaml';

export function modulesHashOf(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function commandOf(gate: GateName, input: PassConfigInput): Command | undefined {
  if (gate === 'clean-room') {
    return input.cleanRoom === undefined ? undefined : input.commands.cleanRoom;
  }
  if (gate === 'preflight') return input.commands.preflight;
  return gate === 'red-proof' ? RED_PROOF_KEY : GATE_COMMANDS[gate];
}

export function passConfigOf(gate: GateName, input: PassConfigInput): string | undefined {
  const command = commandOf(gate, input);
  if (command === undefined || !CACHED_GATES.includes(gate)) return undefined;
  if (gate === 'clean-room') return configHashOf(command, { ...input.cleanRoom });
  return configHashOf(
    command,
    STATE_GATES.includes(gate)
      ? {
          state: input.state,
          expectedRedFailures: input.expectedRedFailures,
          ...(input.redFlagUnset === true ? { redFlagUnset: true } : {}),
        }
      : {},
  );
}

function contentOf(key: PassKey): string {
  return key.content ?? `head:${key.head}`;
}

export function sameKey(pass: PassKey, key: PassKey): boolean {
  return (
    pass.gate === key.gate &&
    pass.config === key.config &&
    contentOf(pass) === contentOf(key) &&
    pass.base === key.base &&
    pass.modules === key.modules &&
    pass.runner === key.runner
  );
}

export function foundPass(passes: readonly GatePass[], key: PassKey): GatePass | undefined {
  return passes.find((pass) => sameKey(pass, key));
}

export function withPass(passes: readonly GatePass[], pass: GatePass, now: number): GatePass[] {
  const kept = passes.filter(
    (each) => !sameKey(each, pass) && now - each.passedAt <= PASS_MAX_AGE_MS,
  );
  return [...kept, pass].slice(-MAX_PASSES);
}

export function passedEarlierLine(pass: GatePass, part?: string): string {
  return `${part ?? pass.gate}: passed earlier at ${isoOf(pass.passedAt)}`;
}
