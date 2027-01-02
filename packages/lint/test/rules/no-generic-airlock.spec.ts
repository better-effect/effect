import { cwd } from 'node:process';
import { noGenericAirlockRule } from '../../src/rules/no-generic-airlock.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report } from '../support/cases.ts';

const CORE = "import { airlock, airlockSync } from '@better-effect/core';";
const DOOR = "const door = airlock({ classify: () => 'bad' });";
const SYNC = "export function attempt(call) { return airlockSync(call, () => 'bad'); }";
const BORDER = 'src/airlocks/store.ts';

const lines = (...rows: readonly string[]): string => rows.join('\n');

const allowed = (id: string, behaviour: string, code: string, filename = BORDER): ValidCase => ({
  name: `[${id}] ${behaviour}`,
  filename,
  code,
});

const reported = (
  id: string,
  behaviour: string,
  code: string,
  fn: string,
  callback: string,
  filename = BORDER,
): InvalidCase => ({
  name: `[${id}] ${behaviour}`,
  filename,
  code,
  errors: [report('genericAirlock', { fn, callback })],
});

const guarded =
  'export const guarded = (call) => door(async (signal) => await untilAborted(signal, call()));';

const valid: readonly ValidCase[] = [
  allowed(
    'GBD-07',
    'a door that calls a named library function is allowed',
    lines(
      CORE,
      DOOR,
      "export const parse = (text) => airlockSync(() => JSON.parse(text), () => 'bad');",
      'export const load = (url) => door(async (signal) => await fetch(url, { signal }));',
    ),
  ),
  allowed(
    'GBD-08',
    'a file outside a border folder is not judged',
    lines(CORE, SYNC),
    'src/store.ts',
  ),
  allowed(
    'GBD-09',
    'a function that is not exported is not judged',
    lines(CORE, "function attempt(call) { return airlockSync(call, () => 'bad'); }"),
  ),
  allowed(
    'GBD-10',
    'an inline function that does other work is allowed',
    lines(CORE, DOOR, guarded),
  ),
  allowed(
    'GBD-11',
    'an inline function that passes an outer value is allowed',
    lines(CORE, DOOR, 'export const start = (call, root) => door(async () => await call(root));'),
  ),
  allowed(
    'GBD-12',
    'airlockSync from another module is not a door',
    lines("import { airlockSync } from 'other';", SYNC),
  ),
  allowed(
    'GBD-13',
    'a parameter of an inner function is not the callback of the export',
    lines(
      CORE,
      "export const all = (calls) => calls.map((call) => airlockSync(call, () => 'bad'));",
    ),
  ),
  allowed(
    'GBD-14',
    'a door with no argument and a loop of constants is allowed, an exceptional input',
    lines(
      CORE,
      'const a = b;',
      'const b = a;',
      'export const none = (call) => [airlockSync(), a(call)];',
    ),
  ),
  allowed(
    'GBD-18',
    'a member of a parameter is not the callback',
    lines(CORE, DOOR, 'export const start = (steps) => door(steps.run);'),
  ),
  allowed(
    'GBD-91',
    '[regression] an arrow that spreads the arguments of the outer function is allowed',
    lines(CORE, DOOR, 'export function attempt(call) { return door(() => call(...arguments)); }'),
  ),
  allowed(
    'GBD-92',
    '[regression] a function that passes its arguments object as one value is allowed',
    lines(
      CORE,
      DOOR,
      'export const attempt = (call) => door(function () { return call(arguments); });',
    ),
  ),
  allowed(
    'GBD-93',
    '[regression] a spread of a property named arguments is allowed',
    lines(
      CORE,
      DOOR,
      'export const attempt = (call, x) => door(function () { return call(...x.arguments); });',
    ),
  ),
  allowed(
    'GBD-94',
    '[regression] an outer value beside the spread arguments object is allowed',
    lines(
      CORE,
      DOOR,
      'export const attempt = (call, x) => door(function () { return call(x, ...arguments); });',
    ),
  ),
];

const invalid: readonly InvalidCase[] = [
  reported(
    'GBD-01',
    'airlockSync runs the callback it was given',
    lines(CORE, SYNC),
    'attempt',
    'call',
  ),
  reported(
    'GBD-02',
    'a door written at the call runs the callback',
    lines(CORE, "export const attempt = (call) => airlock({ classify: () => 'bad' })(call);"),
    'attempt',
    'call',
  ),
  reported(
    'GBD-03',
    'a door constant runs the callback of a function that an export list names',
    lines(CORE, DOOR, 'function attempt(call) { return door(call); }', 'export { attempt };'),
    'attempt',
    'call',
  ),
  reported(
    'GBD-04',
    'a door that a local function returns runs the callback',
    lines(
      CORE,
      'const doorFor = (label) => Object.freeze(airlock({ classify: () => label }));',
      "export class Store { attempt(call) { return doorFor('db')(call); } }",
    ),
    'attempt',
    'call',
  ),
  reported(
    'GBD-05',
    'an inline function that only calls the callback is that callback',
    lines(
      CORE,
      DOOR,
      'export const attempt = (call) => door(async (signal) => await call(signal));',
    ),
    'attempt',
    'call',
  ),
  reported(
    'GBD-06',
    'a block that only returns a destructured callback is that callback',
    lines(
      CORE,
      "export const attempt = ({ call }) => airlockSync(() => { return call(); }, () => 'bad');",
    ),
    'attempt',
    'call',
  ),
  reported(
    'GBD-15',
    'a nameless default export is reported once, as function, an exceptional input',
    lines(CORE, DOOR, "export default (call) => [door(call), airlockSync(call, () => 'bad')];"),
    'function',
    'call',
  ),
  {
    ...reported(
      'GBD-16',
      'airlockDirs makes another folder a border',
      lines(CORE, SYNC),
      'attempt',
      'call',
      'src/gateways/store.ts',
    ),
    options: [{ airlockDirs: ['src/gateways'] }],
  },
  {
    ...reported(
      'GBD-17',
      'airlockModules makes a door from another module count',
      lines("import { airlockSync } from '../doors.ts';", SYNC),
      'attempt',
      'call',
    ),
    options: [{ airlockModules: ['src/doors'] }],
  },
  reported(
    'GBD-90',
    'a function that only forwards its own arguments object is the callback',
    lines(
      CORE,
      DOOR,
      'export const attempt = (call) => door(function () { return call(...arguments); });',
    ),
    'attempt',
    'call',
  ),
];

runRuleCases(
  'no-generic-airlock',
  noGenericAirlockRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'], cwd: cwd() },
);
