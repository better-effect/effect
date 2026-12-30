import { afterEach, describe, expect, it } from '@rstest/core';
import { publicCallables, syncTwinNaming } from '@better-effect/tools-lint-api';
import type { PublicApi } from '@better-effect/tools-lint-api';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '@better-effect/tools-test-support/lint-api-root';
import { SOURCES } from './support/lint-api-sources.ts';
import { apiOk } from './support/lint-api-entries.ts';

const CHECK_TIMEOUT_MS = 60_000;
const DEMO_FILE = 'packages/demo/src/index.ts';
const SUFFIX_TEXT = 'ends in "Sync"';
const WAITING_TEXT = 'starts with "try" but returns a promise';

const FILES_SOURCE = [
  'function readSync(): void {}',
  'export const Files = {',
  '  node: {',
  '    readSync,',
  '    tryWait: async (): Promise<void> => {},',
  '  },',
  '  plain: { read: (): void => {} },',
  '};',
].join('\n');

const TREE_SOURCE = [
  'export interface Tree {',
  '  readonly next: Tree;',
  '  readonly kids: readonly Tree[];',
  '  writeSync(): void;',
  '  leaf: { openSync(): void };',
  '}',
].join('\n');

const OBJECTS_SOURCE = [
  'export declare class Box {',
  '  readonly inner: { readSync(): void; deeper: { tryNow(): Promise<void> } };',
  '}',
  'export declare const maybe: {',
  '  a?: { statSync(): void } | undefined;',
  '  n: number;',
  '  s: string;',
  '  arr: string[];',
  '};',
].join('\n');

const DEPENDENCY_SOURCE = [
  "import type * as fs from 'node:fs';",
  'export declare const host: { fs: typeof fs; own: { readSync(): void } };',
].join('\n');

const FLAT_SOURCE = [
  'export function readSync(): void {}',
  'export class Store {',
  '  open(): void {}',
  '  static closeSync(): void {}',
  '}',
  'export interface Port {',
  '  tryNow(): boolean;',
  '}',
  'export const tools = {',
  '  loadSync: (): void => {},',
  '  tryWait: async (): Promise<void> => {},',
  '};',
].join('\n');

const GENERIC_CYCLE_SOURCE = [
  'export interface Chain<T> {',
  '  readonly link: Chain<{ readonly value: T }>;',
  '  readSync(): void;',
  '  leaf: { statSync(): void };',
  '}',
  'export declare const chain: Chain<number>;',
].join('\n');

const FINITE_NESTING_SOURCE = [
  'export interface Box<T> { readonly value: T }',
  'export declare const outer: Box<Box<{ readSync(): void }>>;',
  'export declare const deep: Box<Box<Box<Box<{ tryNow(): Promise<void> }>>>>;',
].join('\n');

const MUTUAL_SOURCE = [
  'export interface Ping<T> { readonly pong: Pong<[T]>; pingSync(): void }',
  'export interface Pong<T> { readonly ping: Ping<{ readonly v: T }>; pongSync(): void }',
  'export declare const ping: Ping<number>;',
  'type Rec = Box<Rec>;',
  'interface Box<T> { readonly value: T; boxSync(): void }',
  'export declare const rec: Rec;',
].join('\n');

const TWICE_SOURCE = [
  'interface Leaf { closeSync(): void }',
  'export declare const pair: { left: Leaf; right: Leaf };',
].join('\n');

const CLOSED_MEMBER_SOURCE = [
  'interface NodeBox<T> { value: T; next: NodeBox<{ readSync(): void }> }',
  'export declare const sample: NodeBox<{ read(): void }>;',
].join('\n');

const SWAP_SOURCE = [
  'interface Duo<A, B> { first: A; swap: Duo<B, A> }',
  'export declare const duo: Duo<{ read(): void }, { statSync(): void }>;',
].join('\n');

const EXPANDING_SOURCE = [
  'type Chain<T> = { link?: Chain<T[]> | undefined; goSync(): void };',
  'export declare const chained: Chain<number>;',
  'export interface Tree<T> { next: { deeper: Tree<{ v: T }> }; openSync(): void }',
  'export declare const tree: Tree<number>;',
  'interface Deep<T> { next: Grow<T>; runSync(): void }',
  'type Grow<T> = Deep<T[]>;',
  'export declare const hidden: Deep<number>;',
  'interface Cond<T> { next: T extends unknown ? Cond<T[]> : never; endSync(): void }',
  'export declare const cond: Cond<number>;',
].join('\n');

const EXPANDING_ARGUMENT_SOURCE = [
  'interface Chain<T> { next: Chain<T extends unknown ? T[] : never>; endSync(): void }',
  'export declare const sample: Chain<number>;',
  'interface Text<T extends string> { next: Text<`${T}x`>; stopSync(): void }',
  "export declare const text: Text<'a'>;",
].join('\n');

const INHERITED_SOURCE = [
  'interface Src<T> { p: T }',
  'interface Deep<U> extends Src<Deep<U[]>> { goSync(): void }',
  'export declare const heir: Deep<number>;',
  'interface Wrap<V> { v: V }',
  'interface Pair<A, B = Wrap<A>> { next: Pair<B>; runSync(): void }',
  'export declare const pair: Pair<number>;',
  'type G<S> = { [K in keyof S]: G<Src<Src<S[K]>>> } & { tagSync(): void };',
  'export declare const mixed: G<Src<number>>;',
].join('\n');

const DESCENT_SOURCE = [
  'type Identity<T> = T extends unknown ? T : never;',
  'interface Box<T> { value: Identity<T> }',
  'export declare const sample: Box<Box<{ readSync(): void }>>;',
  'export declare const deep: Box<Box<Box<Box<{ tryNow(): Promise<void> }>>>>;',
  'export declare const loose: Box<Box<{ readSync(): void } | undefined>>;',
  'type Grow<T> = T extends unknown ? Crate<T[]> : never;',
  'interface Crate<T> { value: Grow<T>; goSync(): void }',
  'export declare const grown: Crate<number>;',
  'type Spill<T> = T extends unknown ? Bin<T[] | undefined> : never;',
  'interface Bin<T> { value: Spill<T>; dropSync(): void }',
  'export declare const spilled: Bin<number>;',
].join('\n');

interface Place {
  readonly name: string;
  readonly file: string;
  readonly line: number;
}

function read(source: string): PublicApi {
  const root = createFixtureRoot({ demo: source });
  return apiOk(root, SOURCES);
}

function namesOf(api: PublicApi): readonly string[] {
  return publicCallables(api).map((callable) => callable.name);
}

function placesOf(api: PublicApi): readonly Place[] {
  return publicCallables(api).map(({ name, file, line }) => ({ name, file, line }));
}

function findingsOf(api: PublicApi): readonly Place[] {
  return syncTwinNaming.check(api).map(({ name, file, line }) => ({ name, file, line }));
}

function messageOf(api: PublicApi, name: string): string | undefined {
  return syncTwinNaming.check(api).find((finding) => finding.name === name)?.message;
}

function at(line: number, name: string): Place {
  return { name, file: DEMO_FILE, line };
}

describe('sync-twin-naming nested members', () => {
  afterEach(removeFixtureRoots);

  it(
    '[NS-01] a nested object member is listed and checked under its full path',
    () => {
      const api = read(FILES_SOURCE);
      expect(namesOf(api)).toStrictEqual([
        'Files.node.readSync',
        'Files.node.tryWait',
        'Files.plain.read',
      ]);
      expect(findingsOf(api)).toStrictEqual([
        at(4, 'Files.node.readSync'),
        at(5, 'Files.node.tryWait'),
      ]);
      expect(messageOf(api, 'Files.node.readSync')).toContain(SUFFIX_TEXT);
      expect(messageOf(api, 'Files.node.tryWait')).toContain(WAITING_TEXT);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NS-02] a type that refers to itself ends and lists each callable once',
    () => {
      const api = read(TREE_SOURCE);
      expect(namesOf(api)).toStrictEqual(['Tree.writeSync', 'Tree.leaf.openSync']);
      expect(findingsOf(api)).toStrictEqual([at(4, 'Tree.writeSync'), at(5, 'Tree.leaf.openSync')]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NS-03] optional objects and class fields are followed, plain values and arrays are not',
    () => {
      const api = read(OBJECTS_SOURCE);
      expect(namesOf(api)).toStrictEqual([
        'Box.inner.readSync',
        'Box.inner.deeper.tryNow',
        'maybe.a.statSync',
      ]);
      expect(findingsOf(api)).toStrictEqual([
        at(2, 'Box.inner.readSync'),
        at(2, 'Box.inner.deeper.tryNow'),
        at(5, 'maybe.a.statSync'),
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NS-04] a member typed by a dependency is never followed',
    () => {
      const api = read(DEPENDENCY_SOURCE);
      expect(api.program.getSemanticDiagnostics()).toStrictEqual([]);
      expect(namesOf(api)).toStrictEqual(['host.own.readSync']);
      expect(findingsOf(api)).toStrictEqual([at(2, 'host.own.readSync')]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NS-05] [regression] a flat API keeps its names, files and lines',
    () => {
      expect(placesOf(read(FLAT_SOURCE))).toStrictEqual([
        at(1, 'readSync'),
        at(3, 'Store.open'),
        at(4, 'Store.closeSync'),
        at(7, 'Port.tryNow'),
        at(10, 'tools.loadSync'),
        at(11, 'tools.tryWait'),
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NS-06] a recursive generic ends where its written type repeats',
    () => {
      expect(namesOf(read(GENERIC_CYCLE_SOURCE))).toStrictEqual([
        'Chain.readSync',
        'Chain.leaf.statSync',
        'chain.readSync',
        'chain.leaf.statSync',
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NS-07] a finite nesting of one generic is followed to its end',
    () => {
      const api = read(FINITE_NESTING_SOURCE);
      expect(namesOf(api)).toStrictEqual([
        'outer.value.value.readSync',
        'deep.value.value.value.value.tryNow',
      ]);
      expect(findingsOf(api)).toStrictEqual([
        at(2, 'outer.value.value.readSync'),
        at(3, 'deep.value.value.value.value.tryNow'),
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NS-08] mutual recursion and a self-instantiating alias end',
    () => {
      expect(namesOf(read(MUTUAL_SOURCE))).toStrictEqual([
        'Ping.pong.pongSync',
        'Ping.pingSync',
        'Pong.ping.pingSync',
        'Pong.pongSync',
        'ping.pong.pongSync',
        'ping.pingSync',
        'rec.boxSync',
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NS-09] the same type under two properties gives both names',
    () => {
      expect(namesOf(read(TWICE_SOURCE))).toStrictEqual([
        'pair.left.closeSync',
        'pair.right.closeSync',
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NS-10] a repeated declaration with a closed written type is followed',
    () => {
      const api = read(CLOSED_MEMBER_SOURCE);
      expect(namesOf(api)).toStrictEqual(['sample.value.read', 'sample.next.value.readSync']);
      expect(findingsOf(api)).toStrictEqual([at(1, 'sample.next.value.readSync')]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NS-11] a member that only passes type parameters on is followed',
    () => {
      expect(namesOf(read(SWAP_SOURCE))).toStrictEqual([
        'duo.first.read',
        'duo.swap.first.statSync',
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NS-12] recursions that build a new type on every step end',
    () => {
      expect(namesOf(read(EXPANDING_SOURCE))).toStrictEqual([
        'chained.goSync',
        'Tree.openSync',
        'tree.openSync',
        'hidden.runSync',
        'cond.next.endSync',
        'cond.endSync',
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NS-13] [regression] an expansion inside a type argument ends',
    () => {
      expect(namesOf(read(EXPANDING_ARGUMENT_SOURCE))).toStrictEqual([
        'sample.endSync',
        'text.stopSync',
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NS-14] an expansion through heritage, a default or a mapped member ends',
    () => {
      expect(namesOf(read(INHERITED_SOURCE))).toStrictEqual([
        'heir.goSync',
        'heir.p.goSync',
        'pair.runSync',
        'mixed.p.tagSync',
        'mixed.tagSync',
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NS-15] a step down into a type argument is followed and a step that builds one stops',
    () => {
      const api = read(DESCENT_SOURCE);
      const expected = [
        at(3, 'sample.value.value.readSync'),
        at(4, 'deep.value.value.value.value.tryNow'),
        at(5, 'loose.value.value.readSync'),
        at(7, 'grown.value.goSync'),
        at(7, 'grown.goSync'),
        at(10, 'spilled.value.dropSync'),
        at(10, 'spilled.dropSync'),
      ];
      expect(placesOf(api)).toStrictEqual(expected);
      expect(findingsOf(api)).toStrictEqual(expected);
    },
    CHECK_TIMEOUT_MS,
  );
});
