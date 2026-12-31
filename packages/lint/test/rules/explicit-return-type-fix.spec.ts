import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { reportAt, reportWithSuggestions } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { explicitReturnTypeRule } from '../../src/rules/explicit-return-type.ts';

const lines = (...rows: string[]): string => rows.join('\n');

function suggestedAt(line: number, column: number, output: string): ExpectedReport {
  return {
    ...reportWithSuggestions('missingReturnType', [{ messageId: 'addReturnType', output }]),
    line,
    column,
  };
}

const fixed: InvalidCase[] = [
  {
    name: '[ERT-01] a primitive return type is written',
    code: 'export const size = (text: string) => text.length',
    output: 'export const size = (text: string): number => text.length',
    errors: [reportAt('missingReturnType', 1, 14)],
  },
  {
    name: '[ERT-02] a promise of a primitive is written',
    code: 'export async function size(text: string) { return text.length }',
    output: 'export async function size(text: string): Promise<number> { return text.length }',
    errors: [reportAt('missingReturnType', 1, 23)],
  },
  {
    name: '[ERT-03] a short union of literals is written with the quotes of the compiler',
    code: "export const label = (active: boolean) => (active ? 'on' : 'off')",
    output: `export const label = (active: boolean): "on" | "off" => (active ? 'on' : 'off')`,
    errors: [reportAt('missingReturnType', 1, 14)],
  },
  {
    name: '[ERT-04] a readonly array is written',
    code: 'export const same = (names: readonly string[]) => names',
    output: 'export const same = (names: readonly string[]): readonly string[] => names',
    errors: [reportAt('missingReturnType', 1, 14)],
  },
  {
    name: '[ERT-05] a type parameter of the function itself is written',
    code: 'export const same = <T>(value: T) => value',
    output: 'export const same = <T>(value: T): T => value',
    errors: [reportAt('missingReturnType', 1, 14)],
  },
  {
    name: '[ERT-06] an interface of the file is written by its name',
    code: lines(
      'interface User { readonly id: string }',
      'export const same = (user: User) => user',
    ),
    output: lines(
      'interface User { readonly id: string }',
      'export const same = (user: User): User => user',
    ),
    errors: [reportAt('missingReturnType', 2, 14)],
  },
  {
    name: '[ERT-07] an exported class of the file is written by its name',
    code: lines('export class Box { readonly id = 1 }', 'export const box = () => new Box()'),
    output: lines(
      'export class Box { readonly id = 1 }',
      'export const box = (): Box => new Box()',
    ),
    errors: [reportAt('missingReturnType', 2, 14)],
  },
  {
    name: '[ERT-14] a global generic type is written with its type arguments',
    code: 'export const counts = () => new Map<string, number>()',
    output: 'export const counts = (): Map<string, number> => new Map<string, number>()',
    errors: [reportAt('missingReturnType', 1, 14)],
  },
  {
    name: '[ERT-17] an enum of the file is written by its name',
    code: lines('enum Level { Low, High }', 'export const same = (level: Level) => level'),
    output: lines('enum Level { Low, High }', 'export const same = (level: Level): Level => level'),
    errors: [reportAt('missingReturnType', 2, 14)],
  },
];

const LONG_UNION =
  '"first-long-choice-name" | "second-long-choice-name" | "third-long-choice-name" | "fourth-long-choice-name"';

const suggested: InvalidCase[] = [
  {
    name: '[ERT-08] [regression] an inline object type stays a suggestion',
    code: 'export const point = () => ({ x: 1, y: 2 })',
    output: null,
    errors: [
      suggestedAt(1, 14, 'export const point = (): { x: number; y: number; } => ({ x: 1, y: 2 })'),
    ],
  },
  {
    name: '[ERT-09] [regression] a function type stays a suggestion',
    code: 'export function adder() { return (n: number) => n + 1 }',
    output: null,
    errors: [
      suggestedAt(
        1,
        17,
        'export function adder(): (n: number) => number { return (n: number) => n + 1 }',
      ),
    ],
  },
  {
    name: '[ERT-10] [regression] a type that the file does not import stays a suggestion',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const load = (id: string) => op()(async () => id)',
    ),
    output: null,
    errors: [
      suggestedAt(
        2,
        14,
        lines(
          "import { op } from '@better-effect/core';",
          'export const load = (id: string): Op<string, never, {}> => op()(async () => id)',
        ),
      ),
    ],
  },
  {
    name: '[ERT-11] [regression] a class of the function body stays a suggestion',
    code: lines(
      'export function make() {',
      '  class Inner { readonly id = 1 }',
      '  return new Inner()',
      '}',
    ),
    output: null,
    errors: [
      suggestedAt(
        1,
        17,
        lines(
          'export function make(): Inner {',
          '  class Inner { readonly id = 1 }',
          '  return new Inner()',
          '}',
        ),
      ),
    ],
  },
  {
    name: '[ERT-12] [regression] a function with an inferred type predicate gets no fix',
    code: "export const isText = (value: unknown) => typeof value === 'string'",
    output: null,
    errors: [
      suggestedAt(
        1,
        14,
        "export const isText = (value: unknown): boolean => typeof value === 'string'",
      ),
    ],
  },
  {
    name: '[ERT-13] [regression] a union of more than 80 characters stays a suggestion',
    code: `export const same = (choice: ${LONG_UNION}) => choice`,
    output: null,
    errors: [
      suggestedAt(1, 14, `export const same = (choice: ${LONG_UNION}): ${LONG_UNION} => choice`),
    ],
  },
  {
    name: '[ERT-15] [regression] a type imported under another name stays a suggestion',
    code: lines(
      "import { op } from '@better-effect/core';",
      "import type { Op as Task } from '@better-effect/core';",
      'export type Kept = Task<string>;',
      'export const load = (id: string) => op()(async () => id)',
    ),
    output: null,
    errors: [
      suggestedAt(
        4,
        14,
        lines(
          "import { op } from '@better-effect/core';",
          "import type { Op as Task } from '@better-effect/core';",
          'export type Kept = Task<string>;',
          'export const load = (id: string): Op<string, never, {}> => op()(async () => id)',
        ),
      ),
    ],
  },
  {
    name: '[ERT-16] [regression] a class type parameter that the method shadows stays a suggestion',
    code: lines(
      'export class Box<T> {',
      '  constructor(readonly value: T) {}',
      '  read<T>(other: T) { return this.value }',
      '}',
    ),
    output: null,
    errors: [
      suggestedAt(
        3,
        3,
        lines(
          'export class Box<T> {',
          '  constructor(readonly value: T) {}',
          '  read<T>(other: T): T { return this.value }',
          '}',
        ),
      ),
    ],
  },
];

runRuleCases(
  'explicit-return-type (fix)',
  explicitReturnTypeRule,
  { valid: [], invalid: [...fixed, ...suggested] },
  { hosts: ['eslint'], typed: true },
);
