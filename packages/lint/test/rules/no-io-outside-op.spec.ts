import { describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import { panic } from '@better-effect/kernel';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { coreProgram } from '../support/core-program.ts';
import { messagesOf, rowOf } from '../../src/catalogue.ts';
import { noIoOutsideOpRule } from '../../src/rules/no-io-outside-op.ts';

const ID = 'no-io-outside-op';
const MESSAGE_ID = 'ioOutsideOp';
const FILE = 'packages/cli/src/load.ts';
const FIX_MARK = '. Fix: ';

const lines = (...rows: string[]): string => rows.join('\n');

const CORE_AIRLOCK = "import { airlock } from '@better-effect/core';";
const CORE_SYNC = "import { airlockSync } from '@better-effect/core';";
const CORE_OP = "import { op } from '@better-effect/core';";
const EDGE_ATTEMPT = "import { attempt } from './airlocks/net.ts';";
const SYNC_DOOR = "import { hasEntry } from './airlocks/files.ts';";
const NET_WRAPPER = "const net = airlock({ classify: () => 'defect' });";

interface Found {
  readonly needle: string;
  readonly fn: string;
  readonly call: string;
  readonly nth?: number;
}

function positionOf(code: string, needle: string, nth: number): readonly [number, number] {
  let index = -1;
  for (let seen = 0; seen < nth; seen += 1) index = code.indexOf(needle, index + 1);
  if (index < 0) return panic(new Error(`the case holds no "${needle}" number ${String(nth)}`));
  const before = code.slice(0, index);
  return [before.split('\n').length, index - (before.lastIndexOf('\n') + 1) + 1];
}

function found(code: string, finding: Found): ExpectedReport {
  const [line, column] = positionOf(code, finding.needle, finding.nth ?? 1);
  return reportAt(MESSAGE_ID, line, column, { fn: finding.fn, call: finding.call });
}

function reported(
  id: string,
  name: string,
  code: string,
  findings: readonly Found[],
  filename: string = FILE,
): InvalidCase {
  return {
    name: `[${id}] ${name}`,
    code,
    filename,
    errors: findings.map((finding) => found(code, finding)),
    output: null,
  };
}

function silent(id: string, name: string, code: string, filename: string = FILE): ValidCase {
  return { name: `[${id}] ${name}`, code, filename };
}

const invalid: InvalidCase[] = [
  reported(
    'IOO-01',
    'a plain function that calls an airlock export is reported with its name and the callee',
    lines(
      EDGE_ATTEMPT,
      'declare function readText(path: string): Promise<string>;',
      'export async function load() {',
      "  await attempt(async () => readText('a'));",
      '}',
    ),
    [{ needle: 'attempt(', fn: 'load', call: 'attempt' }],
  ),
  reported(
    'IOO-02',
    'a plain function that calls the airlock door is reported',
    lines(
      CORE_AIRLOCK,
      'export function makeNet() {',
      "  return airlock({ classify: () => 'defect' });",
      '}',
    ),
    [{ needle: 'airlock(', fn: 'makeNet', call: 'airlock' }],
  ),
  reported(
    'IOO-02',
    'an aliased import of the door is followed and the alias is the callee',
    lines(
      "import { airlock as door } from '@better-effect/core';",
      'export function makeNet() {',
      "  return door({ classify: () => 'defect' });",
      '}',
    ),
    [{ needle: 'door(', fn: 'makeNet', call: 'door' }],
  ),
  reported(
    'IOO-02',
    'the door of the kernel counts like the door of core',
    lines(
      "import { airlock } from '@better-effect/kernel';",
      'export function makeNet() {',
      "  return airlock({ classify: () => 'defect' });",
      '}',
    ),
    [{ needle: 'airlock(', fn: 'makeNet', call: 'airlock' }],
  ),
  reported(
    'IOO-02',
    'a door that is called and then called again with a callback gives one report, not two',
    lines(
      CORE_AIRLOCK,
      'export function readIt() {',
      "  return airlock({ classify: () => 'defect' })(async (signal) => signal.aborted);",
      '}',
    ),
    [{ needle: 'airlock(', fn: 'readIt', call: 'airlock' }],
  ),
  reported(
    'IOO-03',
    'a wrapper that is a constant of the door is reported where a plain function calls it',
    lines(
      CORE_AIRLOCK,
      NET_WRAPPER,
      'export async function load() {',
      '  return net(async (signal) => signal.aborted);',
      '}',
    ),
    [{ needle: 'net(', fn: 'load', call: 'net' }],
  ),
  reported(
    'IOO-03',
    'a wrapper that a plain function builds in its own body is reported where it is called',
    lines(
      CORE_AIRLOCK,
      'export const guarded = () => {',
      "  const guard = airlock({ classify: () => 'defect' });",
      '  return guard(async () => 1);',
      '};',
    ),
    [
      { needle: 'airlock(', fn: 'guarded', call: 'airlock' },
      { needle: 'guard(', fn: 'guarded', call: 'guard' },
    ],
  ),
  reported(
    'IOO-04',
    'airlockSync around a node:fs call is reported',
    lines(
      CORE_SYNC,
      "import { readFileSync } from 'node:fs';",
      'export function readConfig(path: string) {',
      "  return airlockSync(() => readFileSync(path, 'utf8'), () => undefined);",
      '}',
    ),
    [{ needle: 'airlockSync(', fn: 'readConfig', call: 'airlockSync' }],
  ),
  reported(
    'IOO-04',
    'a member call on a default or namespace import of a node module is I/O',
    lines(
      CORE_SYNC,
      "import fs from 'node:fs';",
      "import * as cp from 'node:child_process';",
      'export function first(path: string) {',
      "  return airlockSync(() => fs.readFileSync(path, 'utf8'), () => undefined);",
      '}',
      'export function second(command: string) {',
      '  return airlockSync(() => cp.execSync(command), () => undefined);',
      '}',
    ),
    [
      { needle: 'airlockSync(', fn: 'first', call: 'airlockSync' },
      { needle: 'airlockSync(', fn: 'second', call: 'airlockSync', nth: 2 },
    ],
  ),
  reported(
    'IOO-04',
    'airlockSync around a call of an npm package is reported',
    lines(
      CORE_SYNC,
      "import { parse } from 'yaml';",
      'export function readYaml(text: string) {',
      '  return airlockSync(() => parse(text), () => undefined);',
      '}',
    ),
    [{ needle: 'airlockSync(', fn: 'readYaml', call: 'airlockSync' }],
  ),
  reported(
    'IOO-04',
    'airlockSync around the global fetch is reported',
    lines(
      CORE_SYNC,
      'export function ping(url: string) {',
      '  return airlockSync(() => fetch(url), () => undefined);',
      '}',
    ),
    [{ needle: 'airlockSync(', fn: 'ping', call: 'airlockSync' }],
  ),
  reported(
    'IOO-04',
    'an aliased airlockSync from the kernel is followed and one I/O call among pure ones is enough',
    lines(
      "import { airlockSync as sync } from '@better-effect/kernel';",
      "import { readFileSync } from 'node:fs';",
      "import { join } from 'node:path';",
      'export function readNamed(name: string) {',
      '  return sync(() => {',
      "    const path = join('data', name);",
      "    const text = readFileSync(path, 'utf8');",
      '    return JSON.parse(text);',
      '  }, () => undefined);',
      '}',
    ),
    [{ needle: 'sync(', fn: 'readNamed', call: 'sync' }],
  ),
  reported(
    'IOO-05',
    'an airlock export that has no Op suffix is reported in a plain function',
    lines(EDGE_ATTEMPT, 'export function download(url: string) {', '  return attempt(url);', '}'),
    [{ needle: 'attempt(', fn: 'download', call: 'attempt' }],
  ),
  reported(
    'IOO-05',
    'an aliased import of an airlock export is reported by its local name',
    lines(
      "import { attempt as tryOnce } from './airlocks/net.ts';",
      'export function download(url: string) {',
      '  return tryOnce(url);',
      '}',
    ),
    [{ needle: 'tryOnce(', fn: 'download', call: 'tryOnce' }],
  ),
  reported(
    'IOO-05',
    'a parent path and an alias specifier with an airlocks folder segment both count',
    lines(
      "import { attempt } from '../airlocks/net.ts';",
      "import { save } from '@app/airlocks/disk';",
      'export function sync(url: string) {',
      '  attempt(url);',
      '  save(url);',
      '}',
    ),
    [
      { needle: 'attempt(', fn: 'sync', call: 'attempt' },
      { needle: 'save(', fn: 'sync', call: 'save' },
    ],
  ),
  reported(
    'IOO-05',
    'each call in each plain function is one report',
    lines(
      EDGE_ATTEMPT,
      'export function first() {',
      '  attempt(1);',
      '  attempt(2);',
      '}',
      'export function second() {',
      '  attempt(3);',
      '}',
    ),
    [
      { needle: 'attempt(1', fn: 'first', call: 'attempt' },
      { needle: 'attempt(2', fn: 'first', call: 'attempt' },
      { needle: 'attempt(3', fn: 'second', call: 'attempt' },
    ],
  ),
  reported(
    'IOO-05',
    'the rule reads the files of every package source folder, nested folders and tool packages too',
    lines(EDGE_ATTEMPT, 'export function download() {', '  return attempt();', '}'),
    [{ needle: 'attempt(', fn: 'download', call: 'attempt' }],
    'packages/tools/pick/src/deep/tracker.ts',
  ),
  reported(
    'IOO-05',
    'the rule holds no folder list: a file in any folder that the config gives it is judged',
    lines(EDGE_ATTEMPT, 'export function download() {', '  return attempt();', '}'),
    [{ needle: 'attempt(', fn: 'download', call: 'attempt' }],
    'src/download.ts',
  ),
  reported(
    'IOO-09',
    'the name of a function that is a constant, a method and a default export that has no name',
    lines(
      EDGE_ATTEMPT,
      'export const fromConstant = async () => {',
      '  await attempt(1);',
      '};',
      'export class Repo {',
      '  async fromMethod() {',
      '    await attempt(2);',
      '  }',
      '}',
      'export default async function () {',
      '  await attempt(3);',
      '}',
    ),
    [
      { needle: 'attempt(1', fn: 'fromConstant', call: 'attempt' },
      { needle: 'attempt(2', fn: 'fromMethod', call: 'attempt' },
      { needle: 'attempt(3', fn: 'the function', call: 'attempt' },
    ],
  ),
  reported(
    'IOO-09',
    'the nearest plain function is reported, and a callback that has no name reads the function',
    lines(
      EDGE_ATTEMPT,
      'export function all(names: string[]) {',
      '  return names.map((name) => attempt(name));',
      '}',
    ),
    [{ needle: 'attempt(', fn: 'the function', call: 'attempt' }],
  ),
  reported(
    'IOO-09',
    'an optional call is a call',
    lines(EDGE_ATTEMPT, 'export function download() {', '  return attempt?.();', '}'),
    [{ needle: 'attempt?.(', fn: 'download', call: 'attempt' }],
  ),
  reported(
    'IOO-11',
    'inside a callback of an airlock wrapper only the call of the wrapper is reported',
    lines(
      CORE_AIRLOCK,
      EDGE_ATTEMPT,
      NET_WRAPPER,
      'export function start() {',
      '  return net(async (signal) => {',
      '    await attempt(signal);',
      '  });',
      '}',
    ),
    [{ needle: 'net(', fn: 'start', call: 'net', nth: 1 }],
  ),
  reported(
    'IOO-11',
    'a name that shadows op is not an op, so its body is a plain function',
    lines(
      CORE_OP,
      EDGE_ATTEMPT,
      'export function build(op: (name: string) => (body: () => Promise<void>) => void) {',
      "  return op('x')(async () => { await attempt(); });",
      '}',
    ),
    [{ needle: 'attempt(', fn: 'the function', call: 'attempt' }],
  ),
  reported(
    'IOO-12',
    'an export without the Op suffix is reported, also when the plain function only builds an op from it',
    lines(
      "import { ghCall } from './airlocks/gh.ts';",
      'declare function wrap<T>(value: T): T;',
      'export function ghCallWithRetry(args: string) {',
      '  return wrap(ghCall(args));',
      '}',
    ),
    [{ needle: 'ghCall(', fn: 'ghCallWithRetry', call: 'ghCall' }],
    'packages/tools/pick/src/tracker.ts',
  ),
  reported(
    'IOO-13',
    'the rule reads the sources of a nested tool package too',
    lines(
      "import { ghCall } from './airlocks/gh.ts';",
      'declare function wrap<T>(value: T): T;',
      'export function ghCallWithRetry(args: string) {',
      '  return wrap(ghCall(args));',
      '}',
    ),
    [{ needle: 'ghCall(', fn: 'ghCallWithRetry', call: 'ghCall' }],
    'libs/process/tools/pick/src/tracker.ts',
  ),
  reported(
    'IOO-14',
    'a sync door whose result is unwrapped is reported although the result is read with kind',
    lines(
      SYNC_DOOR,
      'export function present(path: string) {',
      '  const found = hasEntry(path);',
      "  return found.kind === 'ok' ? unwrap(found) : false;",
      '}',
    ),
    [{ needle: 'hasEntry(path)', fn: 'present', call: 'hasEntry' }],
  ),
  reported(
    'IOO-14',
    'a sync door whose result is unwrapped in the call is reported',
    lines(
      SYNC_DOOR,
      'export function present(path: string) {',
      '  return unwrap(hasEntry(path));',
      '}',
    ),
    [{ needle: 'hasEntry(path)', fn: 'present', call: 'hasEntry' }],
  ),
  reported(
    'IOO-14',
    'a sync door whose result is ignored is reported',
    lines(SYNC_DOOR, 'export function touch(path: string) {', '  hasEntry(path);', '}'),
    [{ needle: 'hasEntry(path)', fn: 'touch', call: 'hasEntry' }],
  ),
  reported(
    'IOO-14',
    'an async door outside an op is reported although its result is read with kind',
    lines(
      SYNC_DOOR,
      'export async function present(path: string) {',
      '  const found = await hasEntry(path);',
      "  return found.kind === 'ok';",
      '}',
    ),
    [{ needle: 'hasEntry(path)', fn: 'present', call: 'hasEntry' }],
  ),
];

const valid: ValidCase[] = [
  silent(
    'IOO-06',
    'airlockSync around a JSON parse is a pure edge',
    lines(
      CORE_SYNC,
      'export function parsed(text: string) {',
      '  return airlockSync(() => JSON.parse(text), () => undefined);',
      '}',
    ),
  ),
  silent(
    'IOO-06',
    'airlockSync around node:path calls is on the pure list',
    lines(
      CORE_SYNC,
      "import { join } from 'node:path';",
      "import path from 'node:path';",
      'export function joined(a: string, b: string) {',
      '  return airlockSync(() => join(a, b), () => undefined);',
      '}',
      'export function resolved(a: string) {',
      "  return airlockSync(() => path.resolve(a, 'x'), () => undefined);",
      '}',
    ),
  ),
  silent(
    'IOO-06',
    'relative imports and @better-effect packages are no I/O inside airlockSync',
    lines(
      CORE_SYNC,
      "import { ok } from '@better-effect/kernel';",
      "import { shape } from './shape.ts';",
      'export function shaped(text: string) {',
      '  return airlockSync(() => ok(shape(text)), () => undefined);',
      '}',
    ),
  ),
  silent(
    'IOO-06',
    'a helper of the same file and a global that is not fetch are no I/O inside airlockSync',
    lines(
      CORE_SYNC,
      'declare function localHelper(text: string): number;',
      'export function counted(text: string) {',
      '  return airlockSync(() => Number.parseInt(String(localHelper(text)), 10), () => undefined);',
      '}',
    ),
  ),
  silent(
    'IOO-06',
    'a type-only import of an npm package is no I/O',
    lines(
      CORE_SYNC,
      "import type { Document } from 'yaml';",
      'export function typed(text: string) {',
      '  return airlockSync((): Document | undefined => JSON.parse(text), () => undefined);',
      '}',
    ),
  ),
  silent(
    'IOO-07',
    'an op that awaits an airlock export is fine',
    lines(
      CORE_OP,
      EDGE_ATTEMPT,
      "export const load = op('load')(async ({ signal }) => {",
      '  await attempt(signal);',
      '});',
    ),
  ),
  silent(
    'IOO-07',
    'an op body may call the door, a wrapper, airlockSync around I/O and fetch',
    lines(
      "import { airlock, airlockSync, op } from '@better-effect/core';",
      "import { readFileSync } from 'node:fs';",
      EDGE_ATTEMPT,
      NET_WRAPPER,
      "export const load = op('load')(async ({ signal }) => {",
      '  await attempt(signal);',
      '  await net(async () => 1);',
      "  airlockSync(() => readFileSync('a', 'utf8'), () => undefined);",
      "  airlock({ classify: () => 'defect' });",
      "  await fetch('https://example.test');",
      '});',
    ),
  ),
  silent(
    'IOO-07',
    'an op built with the op of the kernel is an op',
    lines(
      "import { op } from '@better-effect/kernel';",
      EDGE_ATTEMPT,
      "export const load = op('load')(async ({ signal }) => {",
      '  await attempt(signal);',
      '});',
    ),
  ),
  silent(
    'IOO-05',
    'an airlock export that ends in Op is an op already',
    lines(
      "import { readTextOp } from './airlocks/fs.ts';",
      'export function plan(path: string) {',
      '  return readTextOp(path);',
      '}',
    ),
  ),
  silent(
    'IOO-05',
    'a file called airlocks, a bare specifier and a member of a namespace import are not judged',
    lines(
      "import { check } from './check/airlocks.ts';",
      "import { bare } from 'airlocks/net';",
      "import * as net from './airlocks/net.ts';",
      'export function work() {',
      '  check();',
      '  bare();',
      '  return net.attempt();',
      '}',
    ),
  ),
  silent(
    'IOO-05',
    'a spec file inside a source folder is skipped',
    lines(EDGE_ATTEMPT, 'export function download() {', '  return attempt();', '}'),
    'packages/cli/src/download.spec.ts',
  ),
  silent(
    'IOO-05',
    'a file in a test folder of a package is skipped',
    lines(EDGE_ATTEMPT, 'export function download() {', '  return attempt();', '}'),
    'packages/cli/test/download.ts',
  ),
  silent(
    'IOO-05',
    'the border folder is the home of airlock calls',
    lines(
      CORE_AIRLOCK,
      NET_WRAPPER,
      'export function download(url: string) {',
      '  return net(async () => url);',
      '}',
    ),
    'packages/cli/src/airlocks/net.ts',
  ),
  silent(
    'IOO-05',
    'the border folder of a tool package is skipped too',
    lines(
      "import { airlockSync } from '@better-effect/core';",
      "import { readFileSync } from 'node:fs';",
      'export function read(path: string) {',
      "  return airlockSync(() => readFileSync(path, 'utf8'), () => undefined);",
      '}',
    ),
    'packages/tools/pick/src/airlocks/gh.ts',
  ),
  silent(
    'IOO-09',
    'a shadowed airlockSync is not the door',
    lines(
      "import { readFileSync } from 'node:fs';",
      CORE_SYNC,
      'export function shadowed(airlockSync: (call: () => string) => string) {',
      "  return airlockSync(() => readFileSync('a', 'utf8'));",
      '}',
    ),
  ),
  silent(
    'IOO-09',
    'a shadowed wrapper name and a wrapper that is not a constant of the door are not judged',
    lines(
      CORE_AIRLOCK,
      NET_WRAPPER,
      'declare function build(): (callback: () => number) => number;',
      'export function other(net: (callback: () => number) => number) {',
      '  return net(() => 1);',
      '}',
      'export function indirect() {',
      '  const wrapper = build();',
      '  return wrapper(() => 1);',
      '}',
      'export const keep = net;',
    ),
  ),
  silent(
    'IOO-09',
    'a shadowed fetch and a shadowed node import inside airlockSync are no I/O',
    lines(
      CORE_SYNC,
      "import { readFileSync } from 'node:fs';",
      'export function ping(fetch: (url: string) => string) {',
      "  return airlockSync(() => fetch('a'), () => undefined);",
      '}',
      'export function read(readFileSync: (path: string) => string) {',
      "  return airlockSync(() => readFileSync('a'), () => undefined);",
      '}',
    ),
  ),
  silent(
    'IOO-09',
    'a type-only import and a reference that is not a call are not judged',
    lines(
      "import type { attempt as attemptType } from './airlocks/net.ts';",
      EDGE_ATTEMPT,
      "import type { airlock } from '@better-effect/core';",
      'export type Shape = typeof attemptType;',
      'export type Door = typeof airlock;',
      'export const handle = attempt;',
      'export function pass(consume: (callback: typeof attempt) => void) {',
      '  consume(attempt);',
      '}',
    ),
  ),
  silent(
    'IOO-09',
    'a namespace member of the door is not an identifier callee',
    lines(
      "import * as core from '@better-effect/core';",
      'export function makeNet() {',
      "  return core.airlock({ classify: () => 'defect' });",
      '}',
    ),
  ),
  silent(
    'IOO-09',
    'a local function that has the name of an export is not the export',
    lines(
      EDGE_ATTEMPT,
      'export function wrapper(attempt: (n: number) => number) {',
      '  return attempt(1);',
      '}',
    ),
  ),
  silent(
    'IOO-11',
    'a call at module top level is not in a function',
    lines(
      CORE_AIRLOCK,
      EDGE_ATTEMPT,
      NET_WRAPPER,
      "export const entry = attempt('x');",
      'export const pending = net(async () => 1);',
    ),
  ),
  silent(
    'IOO-11',
    'a callback nested in an op body is inside the op',
    lines(
      CORE_OP,
      EDGE_ATTEMPT,
      "export const loadAll = op('loadAll')(async ({ signal }) => {",
      "  const parts = ['a', 'b'].map((name) => {",
      '    const inner = () => attempt(name);',
      '    return inner();',
      '  });',
      '  await Promise.all(parts);',
      '  await attempt(signal);',
      '});',
    ),
  ),
  silent(
    'IOO-11',
    'a call inside the callback of an airlock door is inside the airlock',
    lines(
      CORE_AIRLOCK,
      EDGE_ATTEMPT,
      NET_WRAPPER,
      'export const wrapped = net(async (signal) => {',
      '  await attempt(signal);',
      '});',
      "export const direct = airlock({ classify: () => 'defect' })(async (signal) => {",
      '  await attempt(signal);',
      '});',
    ),
  ),
  silent(
    'IOO-12',
    'the same call is silent when the airlock export ends in Op',
    lines(
      "import { ghCallOp } from './airlocks/gh.ts';",
      'declare function wrap<T>(value: T): T;',
      'export function ghCallWithRetry(args: string) {',
      '  return wrap(ghCallOp(args));',
      '}',
    ),
    'packages/tools/pick/src/tracker.ts',
  ),
  silent(
    'IOO-14',
    'a sync door whose result is bound and branched on kind is accepted outside an op',
    lines(
      SYNC_DOOR,
      'export function present(path: string) {',
      '  const found = hasEntry(path);',
      "  return found.kind === 'ok' && found.value;",
      '}',
    ),
  ),
  silent(
    'IOO-14',
    'a sync door whose result is read with kind in the call is accepted outside an op',
    lines(
      SYNC_DOOR,
      'export function present(path: string) {',
      "  return hasEntry(path).kind === 'ok';",
      '}',
    ),
  ),
];

runRuleCases(ID, noIoOutsideOpRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

function exampleSpans(fix: string): readonly string[] {
  return [...fix.matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? '');
}

describe('[no-io-outside-op] message and row', () => {
  it('[IOO-01] the message is the what, then Fix, then the op form that names the edge start', () => {
    const text = messagesOf(ID)[MESSAGE_ID] ?? '';
    expect(text).toBe(
      "The function `{{fn}}` does I/O outside an op, so no cancellation, timeout or retry can reach `{{call}}`. Fix: make `{{fn}}` an op: `op('<name>')(async ({ signal }) => { … {{call}} … })`, and start it with `run(<op>)` at the edge (`runMain` at program start)",
    );
    expect(text).toContain(FIX_MARK);
  });

  it('[IOO-13] the op form of the fix example compiles once its placeholders hold names', () => {
    const text = messagesOf(ID)[MESSAGE_ID] ?? '';
    const fix = text.slice(text.indexOf(FIX_MARK) + FIX_MARK.length);
    const spans = exampleSpans(fix);
    const form = spans.find((span) => span.startsWith('op('));
    const start = spans.find((span) => span.startsWith('run('));
    expect(form, 'the fix has an op form').toBeDefined();
    expect(start, 'the fix has a run call').toBeDefined();
    const opCode = (form ?? '')
      .replaceAll('<name>', 'load')
      .replaceAll('{{call}}', 'readText(signal)')
      .replaceAll('…', '');
    const runCode = (start ?? '').replaceAll('<op>', 'load');
    const { program, file } = coreProgram(
      lines(
        "import { op, run } from '@better-effect/core';",
        'declare function readText(signal: AbortSignal): Promise<string>;',
        `export const load = ${opCode};`,
        `export const started = ${runCode};`,
      ),
    );
    const problems = [
      ...program.getSyntacticDiagnostics(file),
      ...program.getSemanticDiagnostics(file),
    ];
    const texts = problems.map((problem) =>
      ts.flattenDiagnosticMessageText(problem.messageText, ' '),
    );
    expect(texts).toStrictEqual([]);
  });

  it('[IOO-10] the row is repo-only: no preset, the oxlint host and no compiler flag', () => {
    const row = rowOf(ID);
    expect(row).toMatchObject({
      id: ID,
      kind: 'enforce',
      severity: 'error',
      needs: 'syntax',
      fix: 'none',
      engine: 'L1',
      presets: [],
      host: ['oxlint'],
      status: 'built',
      docRow: 'D1 DL-484 and #3123',
    });
    expect(row?.requires).toBeUndefined();
  });
});
