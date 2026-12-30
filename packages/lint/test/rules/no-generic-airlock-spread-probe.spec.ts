import { cwd } from 'node:process';
import { noGenericAirlockRule } from '../../src/rules/no-generic-airlock.ts';
import { runRuleCases } from '../harness.ts';
import { report } from '../support/cases.ts';

const HEAD = [
  "import { airlock } from '@better-effect/core';",
  "const door = airlock({ classify: () => 'bad' });",
].join('\n');
const filename = 'src/airlocks/store.ts';
const errors = [report('genericAirlock', { fn: 'attempt', callback: 'call' })];
const code = (row: string): string => `${HEAD}\n${row}`;

runRuleCases(
  'no-generic-airlock',
  noGenericAirlockRule,
  {
    valid: [
      {
        name: '[PROBE-00] a spread outer value is allowed',
        filename,
        code: code('export const attempt = (call, values) => door(() => call(...values));'),
      },
    ],
    invalid: [
      'export const attempt = (call) => door((...args) => call(...args));',
      'export const attempt = (call) => door((signal, ...rest) => call(signal, ...rest));',
      'export const Store = class { attempt(call) { return door(call); } };',
      'export default (class { attempt(call) { return door(call); } });',
    ].map((row, index) => ({
      name: `[PROBE-0${index + 1}] the callback is reported`,
      filename,
      code: code(row),
      errors,
    })),
  },
  { hosts: ['eslint', 'oxlint'], cwd: cwd() },
);
