import { createHash } from 'node:crypto';
import { isArray, isNumber, isString, propertyOf } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { isoOf } from '@better-effect/zf-model';
import type { Command } from '@better-effect/zf-model';
import { GATE_COMMANDS } from './gate-parse.ts';
import type { GateName } from './gate-parse.ts';

export interface GatePass {
  readonly gate: GateName;
  readonly config: string;
  readonly head: string;
  readonly base: string;
  readonly runner: string;
  readonly passedAt: number;
  readonly issue: number;
  readonly runId: string;
}
export interface PassKey {
  readonly gate: GateName;
  readonly config: string;
  readonly head: string;
  readonly base: string;
  readonly runner: string;
}
export interface PassConfigInput {
  readonly state: 'red' | 'green';
  readonly expectedRedFailures: boolean;
}

export const CACHED_GATES: readonly GateName[] = Object.freeze([
  'changed-lint',
  'vocabulary',
  'preflight',
  'red-lint-types',
]);
export const MAX_PASSES = 300;
export const PASS_MAX_AGE_MS = 1_209_600_000;
export const PASS_FILE_VERSION = 1;
const JSON_INDENT = 2;

export function configHashOf(
  command: Command,
  extra: Readonly<Record<string, string | boolean>> = {},
): string {
  return createHash('sha256')
    .update(JSON.stringify([command, Object.entries(extra)]))
    .digest('hex');
}

export function passConfigOf(gate: GateName, input: PassConfigInput): string | undefined {
  const command = GATE_COMMANDS[gate];
  if (command === undefined || !CACHED_GATES.includes(gate)) return undefined;
  return configHashOf(
    command,
    gate === 'preflight'
      ? { state: input.state, expectedRedFailures: input.expectedRedFailures }
      : {},
  );
}

function sameKey(pass: GatePass, key: PassKey): boolean {
  return (
    pass.gate === key.gate &&
    pass.config === key.config &&
    pass.head === key.head &&
    pass.base === key.base &&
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

function gateOf(value: string | undefined): GateName | undefined {
  return CACHED_GATES.find((name) => name === value);
}

function passOf(raw: unknown): GatePass | undefined {
  const gate = gateOf(propertyOf(raw, 'gate', isString));
  const config = propertyOf(raw, 'config', isString);
  const head = propertyOf(raw, 'head', isString);
  const base = propertyOf(raw, 'base', isString);
  const runner = propertyOf(raw, 'runner', isString);
  const passedAt = propertyOf(raw, 'passedAt', isNumber);
  const issue = propertyOf(raw, 'issue', isNumber);
  const runID = propertyOf(raw, 'runId', isString);
  if (
    gate === undefined ||
    config === undefined ||
    head === undefined ||
    base === undefined ||
    runner === undefined ||
    passedAt === undefined ||
    issue === undefined ||
    runID === undefined
  ) {
    return undefined;
  }
  return { gate, config, head, base, runner, passedAt, issue, runId: runID };
}

export function decodePasses(text: string | undefined): readonly GatePass[] {
  if (text === undefined) return [];
  const parsed = parseJson(text);
  if (parsed.kind !== 'ok') return [];
  if (propertyOf(parsed.value, 'version', isNumber) !== PASS_FILE_VERSION) return [];
  const raw = propertyOf(parsed.value, 'passes', isArray);
  if (raw === undefined) return [];
  return raw.flatMap((entry): readonly GatePass[] => {
    const pass = passOf(entry);
    return pass === undefined ? [] : [pass];
  });
}

export function encodePasses(passes: readonly GatePass[]): string {
  return `${JSON.stringify({ version: PASS_FILE_VERSION, passes }, null, JSON_INDENT)}\n`;
}

export function passedEarlierLine(pass: GatePass): string {
  return `${pass.gate}: passed earlier at ${isoOf(pass.passedAt)}`;
}
