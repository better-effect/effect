import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt, reportWithSuggestions } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { explicitReturnTypeRule } from '../../src/rules/explicit-return-type.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const ONLY_OPS = [{ onlyOps: true }];

const valid: ValidCase[] = [
  {
    name: '[explicit-return-type] annotated exported function is accepted',
    code: 'export function f(): number { return 1 }',
  },
  {
    name: '[explicit-return-type] onlyOps ignores functions that are not op factories',
    code: 'export const g = () => 1',
    options: ONLY_OPS,
  },
  {
    name: '[explicit-return-type] valid under onlyOps, an exported function returning a plain Promise is not an op factory',
    code: lines(
      'export async function load(url: string) {',
      '  return fetch(url);',
      '}',
      'export const later = (url: string) => fetch(url);',
    ),
    options: ONLY_OPS,
  },
  {
    name: '[explicit-return-type] valid under onlyOps, fromPromise is no longer recognised and a same-named function of another library is ignored',
    code: lines(
      "import { fromPromise } from 'some-other-lib';",
      'export const t = (u: string) => fromPromise(() => u);',
    ),
    options: ONLY_OPS,
  },
  {
    name: '[explicit-return-type] non-exported functions are ignored',
    code: lines('const h = () => 1', 'function k() { return 2 }'),
  },
  {
    name: '[explicit-return-type] ambient declarations and overload signatures are not checked',
    code: lines(
      'export declare function d(): void',
      'export function o(a: string): string',
      'export function o(a: number): number',
      'export function o(a: string | number): string | number { return a }',
    ),
  },
  {
    name: '[explicit-return-type] nested functions inside an exported function are not checked',
    code: lines(
      'export function outer(): number {',
      '  const inner = () => 1',
      '  return inner()',
      '}',
    ),
  },
  {
    name: '[explicit-return-type] void, never and Promise<void> annotations count as declared',
    code: lines(
      'export function a(): void {}',
      'export function b(): never { throw new Error("x") }',
      'export const c = async (): Promise<void> => {}',
    ),
  },
  {
    name: '[explicit-return-type] constructors and getters of an exported class are not checked',
    code: lines('export class K {', '  constructor() {}', '  get size() { return 1 }', '}'),
  },
  {
    name: '[explicit-return-type] an annotated name exported later is accepted',
    code: lines('const h = (): number => 1', 'export { h }'),
  },
  {
    name: '[explicit-return-type] a constant that declares its function type is accepted',
    code: lines(
      'type Handler = () => Promise<number>',
      'export const f: () => number = () => 1',
      'export const g: Handler = async function () { return 1 }',
      'const h: () => number = () => 1',
      'export { h }',
    ),
  },
  {
    name: '[explicit-return-type][regression] a private method and a #name method are not checked',
    code: lines(
      'export class Repo {',
      '  private load() { return 1 }',
      '  #secret() { return 2 }',
      '}',
    ),
  },
  {
    name: '[explicit-return-type][regression] a protected method is not checked',
    code: lines('export class Repo {', '  protected load() { return 1 }', '}'),
  },
  {
    name: '[explicit-return-type][regression] a setter is not checked',
    code: lines('export class Repo {', '  set size(value: number) {}', '}'),
  },
  {
    name: '[explicit-return-type][regression] methods of a class that is not exported are not checked',
    code: lines('class Repo {', '  load() { return 1 }', '}', 'export const n = 1'),
  },
  {
    name: '[explicit-return-type][regression] annotated public, static and async methods are accepted',
    code: lines(
      'export class Repo {',
      '  load(): number { return 1 }',
      '  static make(): number { return 1 }',
      '  async run(): Promise<number> { return 1 }',
      '}',
    ),
  },
  {
    name: '[explicit-return-type][regression] abstract methods, overload signatures and a declare class are not checked',
    code: lines(
      'export abstract class Shape {',
      '  abstract area()',
      '}',
      'export class Box {',
      '  get(a: string)',
      '  get(a: number)',
      '  get(a: string | number): string | number { return a }',
      '}',
      'export declare class Ambient {',
      '  run()',
      '}',
    ),
  },
  {
    name: '[explicit-return-type][regression] a class property that holds a function is not checked',
    code: lines('export class Repo {', '  load = () => 1', '}'),
  },
  {
    name: '[explicit-return-type][regression] a class declared inside an exported function is not checked',
    code: lines(
      'export function make(): number {',
      '  class Inner {',
      '    load() { return 1 }',
      '  }',
      '  return new Inner().load()',
      '}',
    ),
  },
  {
    name: '[explicit-return-type][regression] onlyOps ignores a public method that returns a plain value',
    code: lines('export class Repo {', '  load(id: string) { return id }', '}'),
    options: ONLY_OPS,
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[explicit-return-type] unannotated exported arrow constant is reported',
    code: 'export const g = () => 1',
    errors: [reportAt('missingReturnType', 1, 14)],
  },
  {
    name: '[explicit-return-type] unannotated exported function declaration is reported on its name',
    code: lines('export function h(a: number) {', '  return a + 1', '}'),
    errors: [reportAt('missingReturnType', 1, 17)],
  },
  {
    name: '[explicit-return-type] an exported function expression constant is reported',
    code: 'export const g = function () { return 1 }',
    errors: [reportAt('missingReturnType', 1, 14)],
  },
  {
    name: '[explicit-return-type] export default function is reported',
    code: 'export default function () { return 1 }',
    errors: [report('missingReturnType')],
  },
  {
    name: '[explicit-return-type] export default arrow is reported',
    code: 'export default () => 1',
    errors: [report('missingReturnType')],
  },
  {
    name: '[explicit-return-type] onlyOps catches an exported op factory',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export const load = (id: string) => op()(async () => id)',
    ),
    options: ONLY_OPS,
    errors: [reportAt('missingReturnType', 2, 14)],
  },
  {
    name: '[explicit-return-type] onlyOps catches an inline airlock factory',
    code: lines(
      "import { airlock } from '@better-effect/core';",
      'declare function readText(url: string, signal: AbortSignal): Promise<string>;',
      'export function fetchText(url: string) {',
      '  return airlock({ classify: (e: unknown) => String(e) })((signal) => readText(url, signal));',
      '}',
    ),
    options: ONLY_OPS,
    errors: [reportAt('missingReturnType', 3, 17)],
  },
  {
    name: '[explicit-return-type] onlyOps catches a factory that calls an airlock wrapper constant of the same file',
    code: lines(
      "import { airlock } from '@better-effect/core';",
      'declare function fetchRow(id: string, signal: AbortSignal): Promise<string>;',
      'export const db = airlock({ classify: (e: unknown) => String(e) });',
      'export const query = (id: string) => db((signal) => fetchRow(id, signal));',
    ),
    options: ONLY_OPS,
    errors: [reportAt('missingReturnType', 4, 14)],
  },
  {
    name: '[explicit-return-type] onlyOps catches a block body whose returned expression is an op call',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export function plain(id: string) {',
      "  if (id === '') {",
      "    return op()(async () => '');",
      '  }',
      '  return op()(async () => id);',
      '}',
    ),
    options: ONLY_OPS,
    errors: [reportAt('missingReturnType', 2, 17)],
  },
  {
    name: '[explicit-return-type] name exported later is checked as an export',
    code: lines('const h = () => 1', 'export { h }'),
    errors: [reportAt('missingReturnType', 1, 7)],
  },
  {
    name: '[explicit-return-type] untyped hosts report without a suggestion and do not crash',
    code: 'export const untyped = (n: number) => n * 2',
    errors: [reportAt('missingReturnType', 1, 14)],
  },
  {
    name: '[explicit-return-type] every host reports the same positions',
    code: lines('export const g = () => 1', 'export function h() { return 2 }'),
    errors: [reportAt('missingReturnType', 1, 14), reportAt('missingReturnType', 2, 17)],
  },
  {
    name: '[explicit-return-type] a public method of an exported class without a return type is reported on its name',
    code: lines('export class Repo {', '  load(id: string) {', '    return id', '  }', '}'),
    errors: [reportAt('missingReturnType', 2, 3)],
  },
  {
    name: '[explicit-return-type] a static method of an exported class is reported on its name',
    code: lines('export class Repo {', '  static make() { return 1 }', '}'),
    errors: [reportAt('missingReturnType', 2, 10)],
  },
  {
    name: '[explicit-return-type] an async method with the public keyword is reported on its name',
    code: lines('export class Repo {', '  public async run() { return 1 }', '}'),
    errors: [reportAt('missingReturnType', 2, 16)],
  },
  {
    name: '[explicit-return-type] only the unannotated methods of one class are reported',
    code: lines(
      'export class Repo {',
      '  a(): number { return 1 }',
      '  b() { return 2 }',
      '  c() { return 3 }',
      '}',
    ),
    errors: [reportAt('missingReturnType', 3, 3), reportAt('missingReturnType', 4, 3)],
  },
  {
    name: '[explicit-return-type] a class exported later with an export list is checked',
    code: lines('class Repo {', '  load() { return 1 }', '}', 'export { Repo }'),
    errors: [reportAt('missingReturnType', 2, 3)],
  },
  {
    name: '[explicit-return-type] a class exported under another name is checked',
    code: lines('class Repo {', '  load() { return 1 }', '}', 'export { Repo as Store }'),
    errors: [reportAt('missingReturnType', 2, 3)],
  },
  {
    name: '[explicit-return-type] export default class is checked',
    code: lines('export default class {', '  load() { return 1 }', '}'),
    errors: [reportAt('missingReturnType', 2, 3)],
  },
  {
    name: '[explicit-return-type] a class exported by name as default is checked',
    code: lines('class Repo {', '  load() { return 1 }', '}', 'export default Repo'),
    errors: [reportAt('missingReturnType', 2, 3)],
  },
  {
    name: '[explicit-return-type] a method of a subclass of an exported class is reported',
    code: lines(
      'declare class Base {}',
      'export class Repo extends Base {',
      '  load() { return 1 }',
      '}',
    ),
    errors: [reportAt('missingReturnType', 3, 3)],
  },
  {
    name: '[explicit-return-type] onlyOps catches a public method that returns an op call',
    code: lines(
      "import { op } from '@better-effect/core';",
      'export class Repo {',
      '  load(id: string) { return op()(async () => id) }',
      '}',
    ),
    options: ONLY_OPS,
    errors: [reportAt('missingReturnType', 3, 3)],
  },
];

const LOAD_IMPORTS = lines(
  "import { op } from '@better-effect/core';",
  "import type { Op } from '@better-effect/core';",
);
const LOAD_SOURCE = lines(LOAD_IMPORTS, 'export const load = (id: string) => op()(async () => id)');
const LOAD_ANNOTATED = lines(
  LOAD_IMPORTS,
  'export const load = (id: string): Op<string, never, {}> => op()(async () => id)',
);
const COUNT_SOURCE = lines('export function count(xs: string[]) {', '  return xs.length', '}');
const COUNT_ANNOTATED = lines(
  'export function count(xs: string[]): number {',
  '  return xs.length',
  '}',
);
const METHOD_SOURCE = lines(
  'export class Counter {',
  '  count(xs: string[]) {',
  '    return xs.length',
  '  }',
  '}',
);
const METHOD_ANNOTATED = lines(
  'export class Counter {',
  '  count(xs: string[]): number {',
  '    return xs.length',
  '  }',
  '}',
);

function addReturnType(output: string, line: number, column: number): ExpectedReport {
  return {
    ...reportWithSuggestions('missingReturnType', [{ messageId: 'addReturnType', output }]),
    line,
    column,
  };
}

const typedValid: ValidCase[] = [
  {
    name: '[explicit-return-type] idempotent: the annotated load is accepted',
    code: LOAD_ANNOTATED,
  },
  {
    name: '[explicit-return-type][regression] idempotent: the annotated count is accepted',
    code: COUNT_ANNOTATED,
  },
  {
    name: '[explicit-return-type][regression] idempotent: the annotated method is accepted',
    code: METHOD_ANNOTATED,
  },
];

const typedInvalid: InvalidCase[] = [
  {
    name: '[explicit-return-type] typed mode suggests the inferred return type',
    code: LOAD_SOURCE,
    errors: [addReturnType(LOAD_ANNOTATED, 3, 14)],
  },
  {
    name: '[explicit-return-type] typed suggestion on a function declaration with a block body',
    code: COUNT_SOURCE,
    errors: [addReturnType(COUNT_ANNOTATED, 1, 17)],
  },
  {
    name: '[explicit-return-type] typed mode suggests the inferred return type of a public method',
    code: METHOD_SOURCE,
    errors: [addReturnType(METHOD_ANNOTATED, 2, 3)],
  },
];

runRuleCases(
  'explicit-return-type',
  explicitReturnTypeRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
runRuleCases(
  'explicit-return-type (typed)',
  explicitReturnTypeRule,
  { valid: typedValid, invalid: typedInvalid },
  { hosts: ['eslint'], typed: true },
);
