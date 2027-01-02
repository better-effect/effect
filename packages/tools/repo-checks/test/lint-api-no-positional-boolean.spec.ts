import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '@better-effect/tools-test-support/lint-api-root';
import { API_RULES } from '../../../../tools/scripts/lint-api-model.ts';
import { checkRepository, formatFinding } from '../../../../tools/scripts/lint-api.ts';
import type { ApiFinding } from '../../../../tools/scripts/lint-api-types.ts';
import { reportOk } from '../../../../tools/scripts/test/support/lint-api-entries.ts';
import { SOURCES } from '../../../../tools/scripts/test/support/lint-api-sources.ts';

const BOOLEAN = 'no-positional-boolean';
const OPTIONAL = 'no-optional-positional-primitive';
const RULES = API_RULES.filter(({ id }) => id === BOOLEAN || id === OPTIONAL);
const ROOT = path.resolve(import.meta.dirname, '../../../..');
const SOURCE = 'packages/demo/src/index.ts';
const lines = (...rows: readonly string[]): string => `${rows.join('\n')}\n`;
const findings = (root: string): readonly ApiFinding[] => reportOk(root, RULES, SOURCES).findings;
const demo = (...rows: readonly string[]): string => createFixtureRoot({ demo: lines(...rows) });
const places = (root: string): readonly string[] =>
  findings(root).map(({ rule, line, name }) => `${rule} ${String(line)} ${name}`);

const remote = (...rows: readonly string[]): string =>
  createFixtureRoot({
    demo: {
      files: {
        'src/index.ts': lines(...rows),
        'node_modules/remote/package.json': '{"name":"remote","types":"./index.d.ts"}',
        'node_modules/remote/index.d.ts': lines(
          'export declare class Client {',
          '  constructor(fast: boolean);',
          '  send(fast: boolean): void;',
          '  static make(fast: boolean): void;',
          '  static ["skip"](fast: boolean): void;',
          '  protected hide(fast: boolean): void;',
          '}',
          'export interface Port { drain(max?: number): void }',
          'export declare function run(fast: boolean): void;',
        ),
      },
    },
  });
const localFindings = (root: string, names: readonly string[]): readonly string[] => {
  const report = reportOk(root, RULES, SOURCES);
  expect(report.signatures.map(({ name }) => name).toSorted()).toStrictEqual(names);
  return report.findings.map(
    ({ rule, file, line, exportName, name }) =>
      `${rule} ${file}:${String(line)} ${exportName} ${name}`,
  );
};

afterEach(removeFixtureRoots);

describe('PC-022 positional arguments', () => {
  it('[PPB-01] a positional boolean gets the call site fix', () => {
    const root = demo('export function f(subject: string, fast: boolean): void {}');
    expect(findings(root).map(formatFinding)).toStrictEqual([
      `${SOURCE}:1: lint:api/no-positional-boolean f: The positional boolean "fast" hides its meaning at the call site. Move it into the options object as \`options.fast\` (PC-022).`,
    ]);
  });

  it('[PPB-02] an optional number gets the call site fix', () => {
    const root = demo('export function f(subject: string, limit?: number): void {}');
    expect(findings(root).map(formatFinding)).toStrictEqual([
      `${SOURCE}:1: lint:api/no-optional-positional-primitive f: The optional positional primitive "limit" hides its meaning at the call site. Move it into the options object as \`options.limit\` (PC-022).`,
    ]);
  });

  it('[PPB-03] [regression] subjects, required durations, options and rest stay valid', () => {
    const root = demo(
      'interface Op { run(): void }',
      'export function timeout(op: Op, ms: number): void {}',
      'export interface Clock { sleep(ms: number, options?: { fast?: boolean }): void }',
      'export interface FakeClock { advance(ms: number): void; set(time: number): void }',
      'export function take(limit = 3, subject: string): void {}',
      'export function use(n: number | undefined, ...flags: boolean[]): void {}',
      'export function run(...args: [fast: boolean, limit?: number]): void {}',
      'export function corrected(subject: string, options: { fast: boolean }): void {}',
      'export function fixed(subject: string, options?: { limit?: number }): void {}',
    );
    expect(places(root)).toStrictEqual([]);
  });

  it('[PPB-04] optional and default booleans get only the boolean finding', () => {
    const root = demo(
      'export function a(flag?: boolean): void {}',
      'export function b(flag = false): void {}',
      'export function c(first: true, second: false | undefined): void {}',
      'export function d(flag?: true | false, size = 1): void {}',
      'export function e(level?: 1 | 2, key?: symbol, count?: bigint): void {}',
      "export function g(mode?: 'a' | 'b' | number): void {}",
    );
    expect(places(root)).toStrictEqual([
      `${BOOLEAN} 1 a`,
      `${BOOLEAN} 2 b`,
      `${BOOLEAN} 3 c`,
      `${BOOLEAN} 3 c`,
      `${OPTIONAL} 4 d`,
      `${BOOLEAN} 4 d`,
      `${OPTIONAL} 5 e`,
      `${OPTIONAL} 5 e`,
      `${OPTIONAL} 5 e`,
      `${OPTIONAL} 6 g`,
    ]);
    expect(
      findings(root)
        .filter(({ name }) => name === 'c')
        .map(({ message }) => message),
    ).toStrictEqual([
      'The positional boolean "first" hides its meaning at the call site. Move it into the options object as `options.first` (PC-022).',
      'The positional boolean "second" hides its meaning at the call site. Move it into the options object as `options.second` (PC-022).',
    ]);
  });

  it('[PPB-05] only a sole optional string message on a never function is exempt', () => {
    const root = demo(
      'export declare function stop(message?: string): never;',
      'type Text = string; type Bottom = never;',
      'export declare const fail: (message?: Text) => Bottom;',
      'export declare function unreachable(note?: string): never;',
      'export declare function wrong(message?: number): never;',
      'export declare function done(message?: string): void;',
      'export declare function extra(code: number, message?: string): never;',
      "export declare function narrow(message?: 'error'): never;",
      'export interface Port { fail(message?: string): never }',
      'export declare function flag(message?: boolean): never;',
    );
    expect(places(root)).toStrictEqual([
      `${OPTIONAL} 4 unreachable`,
      `${OPTIONAL} 5 wrong`,
      `${OPTIONAL} 6 done`,
      `${OPTIONAL} 7 extra`,
      `${OPTIONAL} 8 narrow`,
      `${OPTIONAL} 9 Port.fail`,
      `${BOOLEAN} 10 flag`,
    ]);
  });

  it('[PPB-06] own methods, constructors and overloads keep their positions', () => {
    const root = demo(
      'export interface Base { drain?(max?: number): void }',
      'export interface Child extends Base { readonly onTick?: (fast: boolean) => void }',
      'export class Pool {',
      '  constructor(fast: boolean) {}',
      '  static make(fast: boolean): void {}',
      '  private skip(fast: boolean): void {}',
      '  protected hide(n?: number): void {}',
      '  #secret(flag: boolean): void {}',
      '}',
      'export type Port = { ["send"](fast: boolean): void };',
      'export function pick(x: string): void; export function pick(x: boolean): void;',
      'export function pick(x: boolean | string, extra?: number): void {}',
      'export const start = (fast: boolean): void => {};',
      'export interface More { a(x: boolean): void; b(y?: number): void }',
    );
    expect(places(root)).toStrictEqual([
      `${OPTIONAL} 1 Base.drain`,
      `${BOOLEAN} 4 Pool.constructor`,
      `${BOOLEAN} 5 Pool.make`,
      `${BOOLEAN} 10 Port.["send"]`,
      `${BOOLEAN} 11 pick`,
      `${BOOLEAN} 13 start`,
      `${OPTIONAL} 14 More.b`,
      `${BOOLEAN} 14 More.a`,
    ]);
  });

  it('[PPB-07] aliases and qualified types follow the binding across a subpath', () => {
    const root = createFixtureRoot({
      demo: {
        exports: { './sub': './src/index.ts' },
        files: {
          'src/index.ts': lines(
            "export { take as select } from './take.ts';",
            "export type { skip } from './take.ts';",
          ),
          'src/take.ts': lines(
            "import type { Flag as Fast, Limit } from './types.ts';",
            "import type * as Types from './types.ts';",
            "import type { Flag } from './other.ts';",
            'export declare function take(a: (Fast), b: Types.Flag, c: Flag, n?: Limit): void;',
            'export declare function skip(x: boolean): void;',
          ),
          'src/types.ts': 'export type Flag = boolean; export type Limit = 1 | 2;',
          'src/other.ts': 'export type Flag = { value: boolean };',
        },
      },
    });
    const report = findings(root);
    expect(report.map(({ rule }) => rule)).toStrictEqual([OPTIONAL, BOOLEAN, BOOLEAN]);
    expect(
      report.map(({ rule, packageName, subpath, file, exportName, name, line, message }) => ({
        rule,
        packageName,
        subpath,
        file,
        exportName,
        name,
        line,
        message,
      })),
    ).toStrictEqual([
      {
        rule: OPTIONAL,
        packageName: '@better-effect/demo',
        subpath: './sub',
        file: 'packages/demo/src/take.ts',
        exportName: 'select',
        name: 'select',
        line: 4,
        message:
          'The optional positional primitive "n" hides its meaning at the call site. Move it into the options object as `options.n` (PC-022).',
      },
      {
        rule: BOOLEAN,
        packageName: '@better-effect/demo',
        subpath: './sub',
        file: 'packages/demo/src/take.ts',
        exportName: 'select',
        name: 'select',
        line: 4,
        message:
          'The positional boolean "a" hides its meaning at the call site. Move it into the options object as `options.a` (PC-022).',
      },
      {
        rule: BOOLEAN,
        packageName: '@better-effect/demo',
        subpath: './sub',
        file: 'packages/demo/src/take.ts',
        exportName: 'select',
        name: 'select',
        line: 4,
        message:
          'The positional boolean "b" hides its meaning at the call site. Move it into the options object as `options.b` (PC-022).',
      },
    ]);
  });

  it('[PPB-08] only resolved primitive types count, including instantiated aliases', () => {
    const root = demo(
      'type Accept<T> = (x: T) => void;',
      'export declare const use: Accept<boolean>;',
      'export declare function send<T extends boolean>(flag: T): void;',
      'export declare function set(key?: string & { tag: true }): void;',
      'export declare function other<T>(x?: T, y?: string | { n: number }): void;',
      'export declare function loose(x?: any, y?: unknown, z?: Missing): void;',
      'export declare function empty(x?: never, y?: undefined): void;',
      'export declare function opts(x?: { [key: string]: boolean; fast: boolean }): void;',
      'declare const value: boolean;',
      'export declare function toggle(x: typeof value): void;',
    );
    expect(places(root)).toStrictEqual([
      `${BOOLEAN} 1 use`,
      `${BOOLEAN} 3 send`,
      `${OPTIONAL} 4 set`,
      `${BOOLEAN} 10 toggle`,
    ]);
  });

  it('[PPB-09] only the tagged mirror is exempt on each pass', () => {
    const root = demo(
      '/** @mirrors keyv */',
      'export interface Kv { set(k: string, v: object, ttlMs?: number): void }',
      'export interface Local { set(k: string, v: object, ttlMs?: number): void }',
      'export const text = "fast: boolean";',
      'export function run(fast:/**/boolean): void {}',
      'export function fixed(options?: { fast?: boolean }): void {}',
    );
    const expected = [`${OPTIONAL} 3 Local.set`, `${BOOLEAN} 5 run`];
    expect(places(root)).toStrictEqual(expected);
    expect(places(root)).toStrictEqual(expected);
  });

  it('[PPB-10] [regression] empty input differs from a missing entry', () => {
    expect(places(demo(''))).toStrictEqual([]);
    const broken = createFixtureRoot({ demo: { files: {} } });
    expect(checkRepository(broken, RULES, SOURCES).kind).toBe('failure');
  });

  it('[PPB-12] wrapped values keep their public type and nested callbacks stay outside it', () => {
    const root = demo(
      'type Run = (flag: boolean) => void;',
      'const run: Run = () => {};',
      'export const start = (run as Run)! satisfies Run;',
      'const box: { run: Run } | undefined = { run };',
      'export const finish = box?.run;',
      'export function register(callback: (fast: boolean) => void): void {}',
      "export const words = 'flag: \\'boolean\\'';",
      'export function inner(fast: { enabled: boolean }): void { void fast; }',
    );
    expect(places(root)).toStrictEqual([`${BOOLEAN} 1 start`, `${BOOLEAN} 1 finish`]);
  });

  it('[PPB-13] constrained optional arguments and explicit receivers are distinguished', () => {
    const root = demo(
      'export declare function send<T extends boolean>(flag?: T): void;',
      'export declare function die<T extends string>(message?: T): never;',
      'export declare function read(this: boolean, limit?: number): void;',
      'export declare function pass<T>(value?: T): void;',
      'export declare function typed(this: boolean, options?: { limit?: number }): void;',
    );
    expect(places(root)).toStrictEqual([
      `${BOOLEAN} 1 send`,
      `${OPTIONAL} 2 die`,
      `${OPTIONAL} 3 read`,
    ]);
  });

  it('[PPB-14] both inherited Error signatures report at the subclass', () => {
    const root = demo('export class Broken extends Error {}');
    expect(findings(root).map(formatFinding)).toStrictEqual([
      `${SOURCE}:1: lint:api/no-optional-positional-primitive Broken.constructor: The optional positional primitive "message" hides its meaning at the call site. Move it into the options object as \`options.message\` (PC-022).`,
      `${SOURCE}:1: lint:api/no-optional-positional-primitive Broken.constructor: The optional positional primitive "message" hides its meaning at the call site. Move it into the options object as \`options.message\` (PC-022).`,
    ]);
  });

  it('[PPB-15] a built-in function reports at its local binding', () => {
    const root = demo('export const parse = Number.parseInt;');
    expect(findings(root).map(formatFinding)).toStrictEqual([
      `${SOURCE}:1: lint:api/no-optional-positional-primitive parse: The optional positional primitive "radix" hides its meaning at the call site. Move it into the options object as \`options.radix\` (PC-022).`,
    ]);
  });

  it('[PPB-16] dependency functions report at their local exports', () => {
    const root = createFixtureRoot({
      demo: {
        files: {
          'src/index.ts': lines(
            "export { run as send } from 'remote';",
            "import { run } from 'remote';",
            'export const start = run;',
            "export * from 'remote';",
          ),
          'node_modules/remote/package.json': '{"name":"remote","types":"./index.d.ts"}',
          'node_modules/remote/index.d.ts': 'export declare function run(fast: boolean): void;',
        },
      },
    });
    expect(findings(root).map(formatFinding)).toStrictEqual([
      `${SOURCE}:1: lint:api/no-positional-boolean send: The positional boolean "fast" hides its meaning at the call site. Move it into the options object as \`options.fast\` (PC-022).`,
      `${SOURCE}:3: lint:api/no-positional-boolean start: The positional boolean "fast" hides its meaning at the call site. Move it into the options object as \`options.fast\` (PC-022).`,
      `${SOURCE}:4: lint:api/no-positional-boolean run: The positional boolean "fast" hides its meaning at the call site. Move it into the options object as \`options.fast\` (PC-022).`,
    ]);
  });

  it('[PPB-17] each method occurs once when a type and a const share a name', () => {
    const clock = demo(
      'export interface Clock { sleep(ms?: number): void }',
      'export declare const Clock: Clock;',
    );
    const port = demo(
      'export type Port = { send(fast: boolean): void };',
      'export declare const Port: Port;',
    );
    expect(localFindings(clock, ['Clock.sleep'])).toStrictEqual([
      `${OPTIONAL} ${SOURCE}:1 Clock Clock.sleep`,
    ]);
    expect(localFindings(port, ['Port.send'])).toStrictEqual([
      `${BOOLEAN} ${SOURCE}:1 Port Port.send`,
    ]);
  });

  it('[PPB-18] dependency methods use the local named re-export', () => {
    const root = remote(
      '',
      "export { Client } from 'remote';",
      "export type { Port } from 'remote';",
    );
    const names = ['Client.constructor', 'Client.make', 'Client.send', 'Port.drain'];
    expect(localFindings(root, names)).toStrictEqual([
      `${BOOLEAN} ${SOURCE}:2 Client Client.constructor`,
      `${BOOLEAN} ${SOURCE}:2 Client Client.send`,
      `${BOOLEAN} ${SOURCE}:2 Client Client.make`,
      `${OPTIONAL} ${SOURCE}:3 Port Port.drain`,
    ]);
  });

  it('[PPB-19] a type-only star exposes instance methods alone', () => {
    const root = remote('', "export type * from 'remote';");
    expect(localFindings(root, ['Client.send', 'Port.drain'])).toStrictEqual([
      `${OPTIONAL} ${SOURCE}:2 Port Port.drain`,
      `${BOOLEAN} ${SOURCE}:2 Client Client.send`,
    ]);
  });

  it('[PPB-20] nullable flags stay boolean and null alone is no flag', () => {
    const root = demo(
      'export declare function f(fast: boolean | null): void;',
      'export declare function g(fast?: boolean | null): void;',
      'export declare function h(value: null): void;',
      'export declare function i(value?: null): void;',
      'export declare function j(value?: boolean | number | null): void;',
    );
    expect(places(root)).toStrictEqual([
      `${BOOLEAN} 1 f`,
      `${BOOLEAN} 2 g`,
      `${OPTIONAL} 4 i`,
      `${OPTIONAL} 5 j`,
    ]);
  });

  it('[PPB-11] the default gate loads both rules once and accepts repository signatures', () => {
    expect(RULES.map(({ id }) => id).toSorted()).toStrictEqual([OPTIONAL, BOOLEAN]);
    const report = reportOk(ROOT, undefined, SOURCES);
    expect(report.signatures.some(({ name }) => name === 'unreachable')).toBe(true);
    expect(report.entries.some(({ packageName }) => packageName === '@better-effect/cli')).toBe(
      false,
    );
    expect(report.findings.filter(({ rule }) => rule === BOOLEAN || rule === OPTIONAL)).toEqual([]);
  });
});
