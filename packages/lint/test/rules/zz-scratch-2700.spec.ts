import { cwd } from 'node:process';
import { noGenericAirlockRule } from '../../src/rules/no-generic-airlock.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';

const head = [
  "import { airlock, airlockSync } from '@better-effect/core';",
  "const door = airlock({ classify: () => 'bad' });",
];
const code = (...rows: readonly string[]): string => [...head, ...rows].join('\n');
const filename = 'src/airlocks/store.ts';

const reported = (row: string, fn = 'attempt', callback = 'call'): InvalidCase => ({
  name: row,
  filename,
  code: code(row),
  errors: [report('genericAirlock', { fn, callback })],
});

const quiet = (row: string): ValidCase => ({ name: row, filename, code: code(row) });

const invalid: readonly InvalidCase[] = [
  reported(
    "export const attempt: (call: () => number) => unknown = call => airlockSync(call, () => 'bad');",
  ),
  reported('export const attempt = ((call) => door(call)) satisfies Function;'),
  reported('export const attempt = ((call) => door(call)) as Function;'),
  reported('const attempt: Function = function (call) { return door(call); }; export { attempt };'),
  reported('const attempt: Function = (call) => door(call); export default attempt;'),
  reported("export const attempt = (call) => Object['freeze'](door)(call);"),
  reported('export const attempt = (call) => globalThis.Object.freeze(door)(call);'),
  reported('const freeze = Object.freeze; export const attempt = (call) => freeze(door)(call);'),
  reported('export const attempt = (call) => door(() => call?.());'),
  reported('export const attempt = (call) => door(async () => await call?.());'),
  reported('export const attempt = (call) => { const invoke = call; return door(invoke); };'),
  reported('export class Store { attempt = (call) => door(call); }'),
  reported('const run = (call) => door(call); export const attempt = run;'),
  reported('export const attempt = (call, second) => [door(call), door(second)];'),
  reported('export function attempt(call) { return door(call); } export { attempt as again };'),
  reported('export const attempt = (call) => door(<Function>call);'),
];

const valid: readonly ValidCase[] = [
  quiet('const hidden = (call) => door(call); export { type hidden };'),
  quiet(
    'const box = { freeze: (_door) => (value) => String(value) }; export const a = (call) => box.freeze(door)(call);',
  ),
  quiet(
    'const Object = { freeze: (_door) => (value) => value }; export const a = (call) => Object.freeze(door)(call);',
  ),
  quiet(
    "let run = airlock({ classify: () => 'bad' }); run = String; export const a = (call) => run(call);",
  ),
  quiet("export const a = (call) => { call = () => JSON.parse('1'); return door(call); };"),
  quiet('export const a = (call) => door(() => { throw call(); });'),
  quiet('export const a = (call) => door(function* () { return call(); });'),
  quiet('export const a = (call) => door(async function* () { return call(); });'),
  quiet('export const a = (call) => door(async () => { throw await call(); });'),
  quiet('export const a = (call) => door((signal = audit()) => call(signal));'),
  quiet('export const a = (call, root) => door((signal = root) => call(signal));'),
  quiet('export class Store { private a = (call) => door(call); #b = (call) => door(call); }'),
];

runRuleCases(
  'no-generic-airlock',
  noGenericAirlockRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'], cwd: cwd() },
);
