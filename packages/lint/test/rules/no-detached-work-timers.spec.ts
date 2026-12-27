import { noDetachedWorkRule } from '../../src/rules/no-detached-work.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';

const HEAD: readonly string[] = [
  "import { op, run } from '@better-effect/core';",
  'const task = op()(async () => 1);',
  'type Timer = (body: () => unknown) => void;',
];

const code = (...rows: readonly string[]): string => [...HEAD, ...rows].join('\n');

const detached = (row: number, column: number) =>
  reportAt('detachedWork', HEAD.length + row, column);

const startsWork = (timer: string): readonly string[] => [
  `    ${timer}(() => run(task, {}));`,
  `    ${timer}(() => use(task));`,
  `    ${timer}(() => op()(async () => 2));`,
];

const withParameter = (name: string, timer: string): ValidCase => ({
  name,
  code: code(
    'op()(async ({ use }) => {',
    `  const later = (${timer}: Timer) => {`,
    ...startsWork(timer),
    '  };',
    '  return later;',
    '});',
  ),
});

const withLocalFunction = (name: string, timer: string): ValidCase => ({
  name,
  code: code(
    'op()(async ({ use }) => {',
    `  function ${timer}(body: () => unknown): void {`,
    '    body();',
    '  }',
    '  const later = () => {',
    ...startsWork(timer),
    '  };',
    '  return later;',
    '});',
  ),
});

const valid: readonly ValidCase[] = [
  withParameter('[DW-08] a parameter setTimeout is no timer', 'setTimeout'),
  withParameter('[DW-09] a parameter setInterval is no timer', 'setInterval'),
  withParameter('[DW-10] a parameter setImmediate is no timer', 'setImmediate'),
  withParameter('[DW-11] a parameter queueMicrotask is no timer', 'queueMicrotask'),
  withLocalFunction('[DW-12] a local function setTimeout is no timer', 'setTimeout'),
  withLocalFunction('[DW-13] a local function setInterval is no timer', 'setInterval'),
  withLocalFunction('[DW-14] a local function setImmediate is no timer', 'setImmediate'),
  withLocalFunction('[DW-15] a local function queueMicrotask is no timer', 'queueMicrotask'),
  {
    name: '[DW-16] an import of setTimeout from another module is no timer',
    code: code("import { setTimeout } from './timers.ts';", 'setTimeout(() => run(task, {}));'),
  },
  {
    name: '[DW-25] [regression] a const beside a type of the same name is no timer',
    code: code(
      'type setTimeout = number;',
      'const setTimeout: Timer = (body) => void body();',
      'setTimeout(() => run(task, {}));',
    ),
  },
  {
    name: '[DW-26] [regression] a parameter is no timer when a type of the same name is nearer',
    code: code(
      'export const later = (setTimeout: Timer) => () => {',
      '  type setTimeout = number;',
      '  setTimeout(() => run(task, {}));',
      '};',
    ),
  },
];

const besideType = (name: string, ...declarations: readonly string[]): InvalidCase => ({
  name,
  code: code(...declarations, 'setTimeout(() => run(task, {}));'),
  errors: [detached(declarations.length + 1, 18)],
  output: null,
});

const invalid: readonly InvalidCase[] = [
  {
    name: '[DW-17] [regression] each platform timer is reported next to a shadowed one',
    code: code(
      'export const other = (setTimeout: Timer) => setTimeout;',
      'export const later = () => {',
      '  setTimeout(() => run(task, {}));',
      '  setInterval(() => run(task, {}));',
      '  setImmediate(() => run(task, {}));',
      '  queueMicrotask(() => run(task, {}));',
      '};',
    ),
    errors: [detached(3, 20), detached(4, 21), detached(5, 22), detached(6, 24)],
    output: null,
  },
  {
    name: '[DW-18] [regression] a timer imported from the platform module is reported',
    code: code(
      "import { setTimeout } from 'node:timers';",
      "import { setInterval } from 'timers';",
      'setTimeout(() => run(task, {}));',
      'setInterval(() => run(task, {}));',
    ),
    errors: [detached(3, 18), detached(4, 19)],
    output: null,
  },
  {
    name: '[DW-19] [regression] an ambient declaration of a timer is reported',
    code: code(
      'declare function setImmediate(body: () => unknown): void;',
      'declare const queueMicrotask: Timer;',
      'setImmediate(() => run(task, {}));',
      'queueMicrotask(() => run(task, {}));',
    ),
    errors: [detached(3, 20), detached(4, 22)],
    output: null,
  },
  besideType('[DW-20] a type alias does not hide the platform timer', 'type setTimeout = number;'),
  besideType('[DW-21] an interface does not hide the platform timer', 'interface setTimeout {}'),
  {
    name: '[DW-22] a type parameter does not hide the platform timer',
    code: code(
      'export function later<setTimeout>(value: setTimeout) {',
      '  setTimeout(() => run(task, {}));',
      '  return value;',
      '}',
    ),
    errors: [detached(2, 20)],
    output: null,
  },
  besideType(
    '[DW-23] a type-only namespace does not hide the platform timer',
    'namespace setTimeout { export type Id = number; }',
  ),
  besideType(
    '[DW-24] a type beside an ambient declaration does not hide the platform timer',
    'type setTimeout = number;',
    'declare function setTimeout(body: () => unknown): void;',
  ),
];

runRuleCases(
  'no-detached-work',
  noDetachedWorkRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
