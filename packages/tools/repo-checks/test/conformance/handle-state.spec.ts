import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { memo } from '@better-effect/cache';
import { op, panic, run, scope } from '@better-effect/core';
import { fakeClock } from '@better-effect/kernel';
import type { Receiver, Sender } from '@better-effect/sync';
import { channel, gate, semaphore, taskMap, topic } from '@better-effect/sync';
import { isNamedDeclaration } from '@better-effect/tools-io/typescript-source';
import { describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import {
  REPO_ROOT,
  libraryPackages,
} from '../../../../../tools/scripts/test/conformance/support/libraries.ts';
import { parsedText } from '../support/source-scan.ts';

const THIS_SPEC = 'packages/tools/repo-checks/test/conformance/handle-state.spec.ts';
const READS = 5;
const LONG_MS = 60_000;

interface StateRow {
  readonly packageName: string;
  readonly handle: string;
  readonly member: string;
  readonly provedIn: string;
}

const HANDLE_STATE: readonly StateRow[] = Object.freeze([
  { packageName: 'cache', handle: 'Memoized', member: 'size', provedIn: THIS_SPEC },
  { packageName: 'kernel', handle: 'FakeClock', member: 'pending', provedIn: THIS_SPEC },
  { packageName: 'kernel', handle: 'Scope', member: 'size', provedIn: THIS_SPEC },
  { packageName: 'sync', handle: 'Gate', member: 'closed', provedIn: THIS_SPEC },
  { packageName: 'sync', handle: 'Receiver', member: 'closed', provedIn: THIS_SPEC },
  { packageName: 'sync', handle: 'Receiver', member: 'size', provedIn: THIS_SPEC },
  { packageName: 'sync', handle: 'Semaphore', member: 'available', provedIn: THIS_SPEC },
  { packageName: 'sync', handle: 'Sender', member: 'closed', provedIn: THIS_SPEC },
  { packageName: 'sync', handle: 'Subscription', member: 'size', provedIn: THIS_SPEC },
  { packageName: 'sync', handle: 'TaskMap', member: 'size', provedIn: THIS_SPEC },
  { packageName: 'sync', handle: 'Topic', member: 'closed', provedIn: THIS_SPEC },
]);

const INPUT_MEMBERS: readonly string[] = Object.freeze([]);

const NO_HANDLE_STATE_PACKAGES: readonly string[] = Object.freeze([
  'config',
  'core',
  'schedule',
  'schema',
  'sql-pg',
  'test',
  'tracing-channel',
  'wire',
]);

const STATE_MEMBERS: readonly string[] = Object.freeze(['available', 'closed', 'pending', 'size']);
const REPORT_CODE: Readonly<RegExp> = Object.freeze(/^```ts\r?\n([\s\S]*?)^```/mu);

const ROW_NAMES = HANDLE_STATE.map(
  ({ packageName, handle, member }) => `${packageName} ${handle}.${member}`,
);
const CLASSIFIED: readonly string[] = [...ROW_NAMES, ...INPUT_MEMBERS];

function memberNameOf(node: ts.TypeElement | ts.ClassElement): string | undefined {
  const { name } = node;
  if (name === undefined) return undefined;
  const key = ts.isComputedPropertyName(name) ? name.expression : name;
  if (ts.isStringLiteralLike(key)) return key.text;
  return ts.isIdentifier(name) ? name.text : undefined;
}

function ownNameOf(node: ts.Node): string | undefined {
  if (ts.isParameter(node)) return `(${node.name.getText()})`;
  if (ts.isTypeParameterDeclaration(node)) return `<${node.name.text}>`;
  if (isNamedDeclaration(node)) return node.name?.text;
  if (ts.isVariableDeclaration(node)) return node.name.getText();
  return ts.isTypeElement(node) || ts.isClassElement(node) ? memberNameOf(node) : undefined;
}

function isStateMember(node: ts.Node): boolean {
  if (ts.isSetAccessor(node)) return false;
  if (!ts.isTypeElement(node) && !ts.isClassElement(node)) return false;
  return STATE_MEMBERS.includes(memberNameOf(node) ?? '');
}

function childrenOf(node: ts.Node): readonly ts.Node[] {
  const found: ts.Node[] = [];
  ts.forEachChild(node, (child) => {
    found.push(child);
  });
  return found;
}

function statePathsIn(node: ts.Node, owners: readonly string[]): readonly string[] {
  const name = ownNameOf(node);
  const names = name === undefined ? owners : [...owners, name];
  const nested = childrenOf(node).flatMap((child) => statePathsIn(child, names));
  return isStateMember(node) ? [names.join('.'), ...nested] : nested;
}

function stateMembersOf(packageName: string, report: string): readonly string[] {
  const code = REPORT_CODE.exec(report)?.[1];
  assert(code !== undefined, `${packageName}: the API report has no ts block`);
  const paths = statePathsIn(parsedText(`${packageName}.api.ts`, code), []);
  return [...new Set(paths)].map((name) => `${packageName} ${name}`).toSorted();
}

function committedReport(packageName: string): string {
  const file = path.join(REPO_ROOT, 'packages', packageName, 'etc', `${packageName}.api.md`);
  return readFileSync(file, 'utf8');
}

function notIn(names: readonly string[], known: readonly string[]): readonly string[] {
  return names.filter((name) => !known.includes(name));
}

function sampleReport(...lines: readonly string[]): string {
  return ['## API Report', '', '```ts', ...lines, '```', ''].join('\n');
}

function stretch<T>(read: () => T): readonly T[] {
  return Array.from({ length: READS }, () => read());
}

const same = <T>(value: T): readonly T[] => stretch(() => value);

const settles = op('settles')(async () => {
  await Promise.resolve();
  return 'settled';
});

const breaks = op('breaks')(async () => {
  await Promise.resolve();
  return panic(new TypeError('broken'));
});

const waits = op('waits')(async (ctx) => {
  await ctx.sleep(LONG_MS, { signal: ctx.signal });
  return 'woke';
});

describe('[conformance] state a user reads on a handle changes only between tasks (PC-017)', () => {
  it('[HSS-01] [regression] every scope:lib package is classified once and every row names its spec', () => {
    const named = [...new Set(HANDLE_STATE.map(({ packageName }) => packageName))];
    const missing = HANDLE_STATE.filter(
      ({ provedIn }) => !existsSync(path.join(REPO_ROOT, provedIn)),
    );
    expect([...named, ...NO_HANDLE_STATE_PACKAGES].toSorted()).toStrictEqual(
      libraryPackages(REPO_ROOT),
    );
    expect(missing).toStrictEqual([]);
  });

  it('[HSS-02] [regression] every declared state member is classified as a handle or an input', () => {
    const found = libraryPackages(REPO_ROOT).flatMap((name) =>
      stateMembersOf(name, committedReport(name)),
    );
    expect(notIn(found, CLASSIFIED)).toStrictEqual([]);
    expect(notIn(CLASSIFIED, found)).toStrictEqual([]);
  });

  it('[HSS-03] [regression] Scope.size holds while three children settle', async () => {
    const reads: number[] = [];
    const outcome = await run(
      scope(
        async (group) => {
          const tasks = [group.spawn(settles), group.spawn(settles), group.spawn(settles)];
          reads.push(...stretch(() => group.size));
          await Promise.all(tasks.map(async ({ done }) => done));
          reads.push(group.size);
        },
        { onExit: 'join' },
      ),
    );
    expect(outcome.kind).toBe('ok');
    expect(reads).toStrictEqual([...same(3), 0]);
  });

  it('[HSS-04] [regression] Scope.size changes by the own spawn and at the await', async () => {
    const reads: number[] = [];
    const outcome = await run(
      scope(
        async (group) => {
          reads.push(group.size);
          const task = group.spawn(settles);
          reads.push(group.size);
          await task.done;
          reads.push(group.size);
        },
        { onExit: 'join' },
      ),
    );
    expect(outcome.kind).toBe('ok');
    expect(reads).toStrictEqual([0, 1, 0]);
  });

  it('[HSS-05] [regression] Scope.size holds while a child breaks', async () => {
    const reads: number[] = [];
    const outcome = await run(
      scope(
        async (group) => {
          const task = group.spawn(breaks);
          reads.push(...stretch(() => group.size));
          await task.done;
          reads.push(group.size);
        },
        { onExit: 'join' },
      ),
    );
    expect(outcome.kind).toBe('defect');
    expect(reads).toStrictEqual([...same(1), 0]);
  });

  it('[HSS-06] [regression] Scope.size holds after the own abort of a child', async () => {
    const reads: number[] = [];
    const outcome = await run(
      scope(
        async (group) => {
          const task = group.spawn(waits);
          task.abort('stop');
          reads.push(...stretch(() => group.size));
          await task.done;
          reads.push(group.size);
        },
        { onExit: 'join' },
      ),
    );
    expect(outcome.kind).toBe('ok');
    expect(reads).toStrictEqual([...same(1), 0]);
  });

  it('[HSS-07] [regression] Scope.size holds after the own abort of the scope', async () => {
    const reads: number[] = [];
    const outcome = await run(
      scope(
        async (group) => {
          group.spawn(waits);
          group.spawn(waits);
          const ended = group.abort('stop');
          reads.push(...stretch(() => group.size));
          await ended;
          reads.push(group.size);
        },
        { onExit: 'join' },
      ),
    );
    expect(outcome.kind).toBe('ok');
    expect(reads).toStrictEqual([...same(2), 0]);
  });

  it('[HSS-08] [regression] FakeClock.pending holds until the clock advances', async () => {
    const clock = fakeClock();
    const sleepers = [clock.sleep(20), clock.sleep(10)];
    expect(stretch(() => [...clock.pending()])).toStrictEqual(same([10, 20]));
    await clock.advance(20);
    await Promise.all(sleepers);
    expect(clock.pending()).toStrictEqual([]);
  });

  it('[HSS-09] [regression] FakeClock.pending holds during an advance that nobody awaits yet', async () => {
    const clock = fakeClock();
    const sleeper = clock.sleep(10);
    const moved = clock.advance(25);
    const reads = stretch(() => [...clock.pending()]);
    expect(reads).toStrictEqual(same(reads[0]));
    await moved;
    await sleeper;
    expect(clock.pending()).toStrictEqual([]);
  });

  it('[HSS-10] [regression] FakeClock.pending holds after an advance that is refused', async () => {
    const clock = fakeClock();
    const sleeper = clock.sleep(10);
    const refused = async (): Promise<void> => {
      await clock.advance(-1);
    };
    await expect(refused()).rejects.toThrow(RangeError);
    expect(stretch(() => [...clock.pending()])).toStrictEqual(same([10]));
    await clock.advance(10);
    await sleeper;
  });

  it('[HSS-11] [regression] FakeClock.pending holds after the own abort of a sleeping child', async () => {
    const clock = fakeClock();
    const sleeps = op('sleeps')(async (ctx) => {
      await clock.sleep(20, { signal: ctx.signal });
      return 'woke';
    });
    const reads: (readonly number[])[] = [];
    const outcome = await run(
      scope(
        async (group) => {
          const task = group.spawn(sleeps);
          await clock.advance(0);
          expect(clock.pending()).toStrictEqual([20]);
          task.abort('stop');
          reads.push(...stretch(() => [...clock.pending()]));
          await task.done;
        },
        { onExit: 'join' },
      ),
    );
    expect(outcome.kind).toBe('ok');
    expect(reads).toStrictEqual(same(reads[0]));
    expect(clock.pending()).toStrictEqual([]);
  });

  it('[HSS-12] [regression] Gate.closed holds until the released waiter runs', async () => {
    const door = gate();
    const closeOnResume = async (): Promise<void> => {
      await door.wait();
      door.close();
    };
    const waiter = closeOnResume();
    door.open();
    expect(stretch(() => door.closed)).toStrictEqual(same(false));
    await waiter;
    expect(door.closed).toBe(true);
  });

  it('[HSS-14] [regression] Memoized.size holds until a queued invalidation runs', async () => {
    const lengthOf = memo(
      (key: string) =>
        op('length-of')(async () => {
          await Promise.resolve();
          return key.length;
        }),
      { clock: fakeClock(), ttl: LONG_MS },
    );
    const invalidateLater = async (): Promise<void> => {
      await Promise.resolve();
      lengthOf.invalidate('a');
    };
    lengthOf.set('a', 1);
    const invalidated = invalidateLater();
    expect(stretch(() => lengthOf.size)).toStrictEqual(same(1));
    await invalidated;
    expect(lengthOf.size).toBe(0);
  });

  it('[HSS-22] [regression] Receiver.size holds until a queued send runs', async () => {
    const queue = channel<number>(3);
    const reader: Receiver<number> = queue;
    const sendLater = async (): Promise<void> => {
      await Promise.resolve();
      expect(queue.trySend(3)).toBe(true);
    };
    expect([queue.trySend(1), queue.trySend(2)]).toStrictEqual([true, true]);
    const sent = sendLater();
    expect(stretch(() => reader.size)).toStrictEqual(same(2));
    await sent;
    expect(reader.size).toBe(3);
  });

  it('[HSS-23] [regression] Sender.closed holds until a queued close runs', async () => {
    const queue = channel<number>(1);
    const writer: Sender<number> = queue;
    const closeLater = async (): Promise<void> => {
      await Promise.resolve();
      expect(queue.close()).toBe(true);
    };
    const ended = closeLater();
    expect(stretch(() => writer.closed)).toStrictEqual(same(false));
    await ended;
    expect(writer.closed).toBe(true);
  });

  it('[HSS-24] [regression] Receiver.closed holds until the released receive resumes', async () => {
    const queue = channel<number>(1);
    const reader: Receiver<number> = queue;
    const closeOnItem = async (): Promise<void> => {
      expect(await reader.receive()).toBe(7);
      expect(queue.close()).toBe(true);
    };
    const ended = closeOnItem();
    expect(queue.trySend(7)).toBe(true);
    expect(stretch(() => reader.closed)).toStrictEqual(same(false));
    await ended;
    expect(reader.closed).toBe(true);
  });

  it('[HSS-25] [regression] TaskMap.size holds while two tasks settle', async () => {
    const reads: number[] = [];
    const outcome = await run(
      scope(
        async (group) => {
          using tasks = taskMap(group);
          const started = [tasks.run('a', settles), tasks.run('b', settles)];
          reads.push(...stretch(() => tasks.size));
          await Promise.all(started.map(async ({ done }) => done));
          reads.push(tasks.size);
        },
        { onExit: 'join' },
      ),
    );
    expect(outcome.kind).toBe('ok');
    expect(reads).toStrictEqual([...same(2), 0]);
  });

  it('[HSS-283-1] Semaphore.available holds until the holder ends its block', async () => {
    const sem = semaphore(2);
    const holdOne = async (): Promise<void> => {
      using permit = await sem.acquire();
      expect(permit.permits).toBe(1);
      await Promise.resolve();
    };
    const ended = holdOne();
    expect(stretch(() => sem.available)).toStrictEqual(same(1));
    await ended;
    expect(sem.available).toBe(2);
  });

  it('[HSS-282-1] Subscription.size holds until a queued publish runs', async () => {
    const hub = topic<number>(3);
    using sub = hub.subscribe();
    const publishLater = async (): Promise<void> => {
      await Promise.resolve();
      expect(hub.tryPublish(2)).toBe(true);
    };
    expect(hub.tryPublish(1)).toBe(true);
    const published = publishLater();
    expect(stretch(() => sub.size)).toStrictEqual(same(1));
    await published;
    expect(sub.size).toBe(2);
  });

  it('[HSS-282-2] Topic.closed holds until a queued close runs', async () => {
    const hub = topic<number>(1);
    const closeLater = async (): Promise<void> => {
      await Promise.resolve();
      expect(hub.close()).toBe(true);
    };
    const ended = closeLater();
    expect(stretch(() => hub.closed)).toStrictEqual(same(false));
    await ended;
    expect(hub.closed).toBe(true);
  });

  it('[HSS-15] [regression] a second handle of one package is reported with its handle and member', () => {
    const report = sampleReport(
      'export interface Scope { readonly size: number; }',
      'export interface Pool { readonly size: number; }',
    );
    expect(notIn(stateMembersOf('kernel', report), CLASSIFIED)).toStrictEqual(['kernel Pool.size']);
  });

  it('[HSS-16] [regression] a declaration and its accessors count once', () => {
    const report = sampleReport(
      'export interface Scope { readonly size: number; }',
      'export class Scope { get size(): number; set size(value: number); }',
      'export class Gauge { get size(): number; set size(value: number); }',
    );
    expect(stateMembersOf('kernel', report)).toStrictEqual([
      'kernel Gauge.size',
      'kernel Scope.size',
    ]);
  });

  it('[HSS-17] [regression] text, parameters, setters and other names are no state', () => {
    const report = sampleReport(
      '// readonly size: number',
      '/* get closed(): boolean */',
      'export const HINT = "readonly pending: number";',
      "export type Phase = 'closed' | 'open';",
      'export type Range = [size: number, available: number];',
      'export function pool(size: number): void;',
      'export interface Names { readonly maxSize: number; readonly [size]: number; }',
      'export class Sink { set pending(value: number); }',
    );
    expect(stateMembersOf('kernel', report)).toStrictEqual([]);
  });

  it('[HSS-18] [regression] each declared form of a member is found, also when it is optional', () => {
    const required = sampleReport(
      'export type Alias = { readonly size: number } | { readonly size: 0 };',
      'export class Box { get closed(): boolean; }',
      'export interface Call { pending(): number; }',
      "export interface Quoted { readonly ['available']: number; }",
      "export interface Direct { readonly 'available': number; }",
      'export type Plain = { readonly size: number };',
      'export interface Outer { readonly stats: { readonly size: number }; }',
      'export function open(): { readonly closed: boolean };',
      'export const shared: { readonly size: number };',
      'export namespace Pools { interface Pool { size: number; } }',
    );
    const optional = sampleReport(
      'export type Alias = { readonly size?: number };',
      'export class Box { readonly closed?: boolean; }',
      'export interface Call { pending?(): number; }',
      "export interface Computed { readonly ['pending']?: number; }",
      'export type Either = { readonly size?: number } | { readonly size?: 0 };',
      'export interface Outer { readonly stats?: { readonly size?: number }; }',
      'export interface Pool { readonly size?: number; }',
      'export namespace Pools { interface Inner { size?: number; } }',
      "export interface Quoted { readonly 'available'?: number; }",
      'export function open(): { readonly closed?: boolean };',
    );
    expect(stateMembersOf('sync', required)).toStrictEqual([
      'sync Alias.size',
      'sync Box.closed',
      'sync Call.pending',
      'sync Direct.available',
      'sync Outer.stats.size',
      'sync Plain.size',
      'sync Pools.Pool.size',
      'sync Quoted.available',
      'sync open.closed',
      'sync shared.size',
    ]);
    expect(stateMembersOf('sync', optional)).toStrictEqual([
      'sync Alias.size',
      'sync Box.closed',
      'sync Call.pending',
      'sync Computed.pending',
      'sync Either.size',
      'sync Outer.stats.size',
      'sync Pool.size',
      'sync Pools.Inner.size',
      'sync Quoted.available',
      'sync open.closed',
    ]);
  });

  it('[HSS-19] [regression] a report with no ts block is an error and not an empty list', () => {
    expect(() => stateMembersOf('sync', '## API Report\n')).toThrow(
      'sync: the API report has no ts block',
    );
    expect(stateMembersOf('sync', sampleReport().replaceAll('\n', '\r\n'))).toStrictEqual([]);
  });

  it('[HSS-20] [regression] a handle is found whatever way the library gives it to the user', () => {
    const report = sampleReport(
      'export interface Pool { readonly size?: number; }',
      'export type Visit = (pool: Pool) => void;',
      'export function subscribe(visit: Visit): void;',
      'export function current(): Visit;',
      'export interface Lane { readonly available: number; }',
      'export type Each<Value> = (value: Value) => void;',
      'export function each(visit: Each<Lane>): void;',
      'export interface Door { readonly closed?: boolean; }',
      'export function door(): Readonly<Required<Door>>;',
      'export function inline(): Required<{ readonly size?: number }>;',
      'export interface First { readonly next: Second; }',
      'export interface Second { readonly pending: number; readonly back: First; }',
    );
    expect(stateMembersOf('sync', report)).toStrictEqual([
      'sync Door.closed',
      'sync Lane.available',
      'sync Pool.size',
      'sync Second.pending',
      'sync inline.size',
    ]);
  });

  it('[HSS-21] [regression] an input has its own path, so its entry never hides a handle', () => {
    const report = sampleReport(
      'export interface PoolOptions { readonly size?: number; }',
      'export interface Pool { readonly size?: number; wait(limits: { readonly size: number }): void; }',
      'export function pool(options: PoolOptions): Pool;',
      'export namespace Input { interface Pool { readonly closed?: boolean; } }',
      'export function make(options: Input.Pool): Pool;',
      'export function open(door: { readonly closed: boolean }): { readonly closed: boolean };',
      'export function fit<Value extends { readonly size: number }>(value: Value): void;',
    );
    const inputs = [
      'kernel Input.Pool.closed',
      'kernel Pool.wait.(limits).size',
      'kernel PoolOptions.size',
      'kernel fit.<Value>.size',
      'kernel open.(door).closed',
    ];
    const found = stateMembersOf('kernel', report);
    expect(notIn(found, inputs)).toStrictEqual(['kernel Pool.size', 'kernel open.closed']);
    expect(notIn(inputs, found)).toStrictEqual([]);
  });
});
