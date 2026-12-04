import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt, reportWithSuggestions } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { explicitReturnTypeRule } from '../../src/rules/explicit-return-type.ts';

// The rule has no autofix, so no case has a string `output`. Untyped hosts (oxlint, ESLint without a
// type-aware parser) report without any suggestion; the typed table runs ESLint with `projectService`
// against the typed fixture project (its core shim declares `op()(body)` returning `Op<A, never, {}>`).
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

/** Expected report with one `addReturnType` suggestion at a 1-based position. */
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
    name: '[explicit-return-type] idempotent: the annotated count is accepted',
    code: COUNT_ANNOTATED,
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
