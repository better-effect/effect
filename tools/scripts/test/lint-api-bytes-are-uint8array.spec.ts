import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { API_RULES } from '../lint-api-model.ts';
import { formatFinding } from '../lint-api.ts';
import type { ApiFinding } from '../lint-api-types.ts';
import { bytesAreUint8Array, outputRoots } from '../lint-api/bytes-are-uint8array.ts';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '@better-effect/tools-test-support/lint-api-root';
import { SOURCES } from './support/lint-api-sources.ts';
import { apiOk, reportOk } from './support/lint-api-entries.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const CHECK_TIMEOUT_MS = 60_000;
const REPOSITORY_FLOOR = 100;
const INDEX_FILE = 'packages/demo/src/index.ts';
const RULE_ID = 'bytes-are-uint8array';
const MESSAGE_PARTS: readonly string[] = ['Uint8Array', 'PC-032'];

const lines = (...rows: readonly string[]): string => `${rows.join('\n')}\n`;

const demoRoot = (...rows: readonly string[]): string =>
  createFixtureRoot({ demo: lines(...rows) });

const sorted = (...rows: readonly string[]): readonly string[] => rows.toSorted();

const CROWD = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j']
  .map((low) => `[name: \`\${string}${low}\${string}${low.toUpperCase()}\${string}\`]: string`)
  .join('; ');

function check(root: string): readonly ApiFinding[] {
  const { findings } = reportOk(root, [bytesAreUint8Array], SOURCES);
  expect(findings.map(({ rule }) => rule)).toStrictEqual(findings.map(() => RULE_ID));
  expect(
    findings.filter(({ message }) => MESSAGE_PARTS.some((part) => !message.includes(part))),
  ).toStrictEqual([]);
  return findings;
}

const placeOf = ({ name, line }: ApiFinding): string => `${name}@${String(line)}`;

const headlineOf = (finding: ApiFinding): string =>
  `${placeOf(finding)} ${finding.message.slice(0, finding.message.indexOf(':'))}`;

function inIndex(
  findings: readonly ApiFinding[],
  describeFinding: (finding: ApiFinding) => string,
): readonly string[] {
  expect(findings.map(({ file }) => file)).toStrictEqual(findings.map(() => INDEX_FILE));
  return findings.map((finding) => describeFinding(finding)).toSorted();
}

const placesOf = (root: string): readonly string[] => inIndex(check(root), placeOf);

const headlinesOf = (root: string): readonly string[] => inIndex(check(root), headlineOf);

const binariesOf = (findings: readonly ApiFinding[], name: string): readonly string[] =>
  findings
    .filter((finding) => finding.name === name)
    .flatMap(({ message }) =>
      message.slice('gives out '.length, message.indexOf(' (')).split(' and '),
    )
    .toSorted();

const missingFrom = (names: readonly string[], wanted: readonly string[]): readonly string[] =>
  wanted.filter((name) => !names.includes(name));

describe('lint:api/bytes-are-uint8array', () => {
  afterEach(removeFixtureRoots);

  it(
    '[BA-01] binary return types are findings (invalid)',
    () => {
      const root = demoRoot(
        'export declare function read(): Promise<ArrayBuffer>;',
        'export declare function share(): SharedArrayBuffer | undefined;',
        "import type { Buffer } from 'node:buffer';",
        'export declare function load(): Buffer;',
        'export declare function view(): DataView;',
      );
      expect(headlinesOf(root)).toStrictEqual(
        sorted(
          'read@1 gives out ArrayBuffer (return)',
          'share@2 gives out SharedArrayBuffer (return)',
          'load@4 gives out Buffer (return)',
          'view@5 gives out DataView (return)',
        ),
      );
      const prefix = `${INDEX_FILE}:1: lint:api/bytes-are-uint8array read:`;
      const formatted = check(root)
        .filter(({ name }) => name === 'read')
        .map((finding) => formatFinding(finding).slice(0, prefix.length));
      expect(formatted).toStrictEqual([prefix]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-02] the global Buffer and ArrayBufferLike are findings (invalid)',
    () => {
      const findings = check(
        demoRoot(
          'export declare function load(): Buffer;',
          'export declare function raw(): ArrayBufferLike;',
        ),
      );
      expect(inIndex(findings, placeOf)).toStrictEqual(sorted('load@1', 'raw@2'));
      expect(binariesOf(findings, 'load')).toStrictEqual(['Buffer']);
      expect(binariesOf(findings, 'raw')).toStrictEqual(['ArrayBuffer', 'SharedArrayBuffer']);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-03] typed arrays are not findings (valid)',
    () => {
      const root = demoRoot(
        'export declare function bytes(): Uint8Array;',
        'export declare function later(): Promise<Uint8Array<ArrayBuffer>>;',
        'export declare function floats(): Float64Array;',
        'export declare function many(): readonly Uint8Array[];',
      );
      expect(placesOf(root)).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-04] inputs are not findings, and a type only inputs reach is not read again (valid)',
    () => {
      const root = demoRoot(
        'export declare function write(data: ArrayBuffer | Uint8Array): void;',
        'export interface WriteOptions { readonly data: ArrayBuffer }',
        'export declare function send(options: WriteOptions): void;',
        'export declare function pull(source: () => ArrayBuffer): void;',
        'export interface Source { read(): ArrayBuffer }',
        'export declare function attach(source: Source): void;',
      );
      expect(placesOf(root)).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-05] what we hand to a callback or a port is an output (invalid)',
    () => {
      const root = demoRoot(
        'export declare function stream(onChunk: (chunk: ArrayBuffer) => void): void;',
        'export interface Sink { write(chunk: Buffer): void }',
        'export declare function drain(sink: Sink): void;',
      );
      expect(headlinesOf(root)).toStrictEqual(
        sorted(
          'stream@1 gives out ArrayBuffer (callback parameter)',
          'Sink.write@2 gives out Buffer (callback parameter)',
        ),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-06] properties and members of what we give out are findings, once each (invalid)',
    () => {
      const root = demoRoot(
        'export interface Reply { readonly body: ArrayBuffer; readonly size: number }',
        'export declare function fetchOne(): Reply;',
        'export declare function fetchTwo(): Promise<Reply>;',
        'export declare class Store { read(): ArrayBuffer; write(data: ArrayBuffer): void; readonly raw: SharedArrayBuffer; private hidden: ArrayBuffer; static empty(): Buffer }',
        'export const EMPTY: ArrayBuffer = new ArrayBuffer(0);',
      );
      expect(placesOf(root)).toStrictEqual(
        sorted('EMPTY@5', 'Reply.body@1', 'Store.empty@4', 'Store.raw@4', 'Store.read@4'),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-07] type arguments of library types are read and a self-referencing type ends (invalid, exceptional)',
    () => {
      const root = demoRoot(
        'export declare function open(): ReadableStream<ArrayBuffer>;',
        'export declare function each(): AsyncIterable<Buffer>;',
        'export declare function table(): Map<string, ArrayBuffer>;',
        'export interface Tree { readonly children: readonly Tree[]; readonly leaf?: ArrayBuffer }',
        'export declare function tree(): Tree;',
        'export declare const node: { readonly self: typeof node; readonly raw: ArrayBuffer };',
        'export interface Box<T> { wrap(): Box<T[]> }',
        'export declare function box(): Box<ArrayBuffer>;',
      );
      expect(placesOf(root)).toStrictEqual(
        sorted('open@1', 'each@2', 'table@3', 'Tree.leaf@4', 'node.raw@6', 'Box.wrap@7'),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-08] a type that no exported value reaches is read as an output (invalid)',
    () => {
      const root = demoRoot(
        'export interface Packet { readonly bytes: Buffer; readonly id: string }',
      );
      expect(headlinesOf(root)).toStrictEqual(['Packet.bytes@1 gives out Buffer (property)']);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-09] a binary name of our own or of another package is not binary (valid)',
    () => {
      const local = demoRoot(
        'interface Buffer { readonly text: string }',
        'export declare function read(): Buffer;',
      );
      expect(placesOf(local)).toStrictEqual([]);

      const installed = createFixtureRoot({
        demo: {
          files: {
            'node_modules/fake-host/package.json': '{"name":"fake-host","types":"./index.d.ts"}',
            'node_modules/fake-host/index.d.ts': lines(
              'export interface SharedArrayBuffer { readonly fake: true }',
            ),
            'src/index.ts': lines(
              "import type { SharedArrayBuffer } from 'fake-host';",
              'export declare function host(): SharedArrayBuffer;',
            ),
          },
        },
      });
      expect(placesOf(installed)).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-10] the repository passes and the rule has walked it (valid)',
    () => {
      expect(reportOk(REPO_ROOT, [bytesAreUint8Array], SOURCES).findings).toStrictEqual([]);
      const roots = outputRoots(apiOk(REPO_ROOT, SOURCES));
      expect(roots.length).toBeGreaterThanOrEqual(REPOSITORY_FLOOR);
      expect(missingFrom(roots, ['run', 'retry', 'wire', 'airlock'])).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it('[BA-11] the rule is registered with the runner (valid)', () => {
    expect(API_RULES).toContain(bytesAreUint8Array);
    expect(bytesAreUint8Array.id).toBe(RULE_ID);
  });

  it(
    '[BA-12] slots that a consumer fills are inputs (valid)',
    () => {
      const root = demoRoot(
        'export declare function sink(): WritableStream<ArrayBuffer>;',
        'export declare function writer(): WritableStreamDefaultWriter<ArrayBuffer>;',
        'export declare function recode(): TransformStream<ArrayBuffer, Uint8Array>;',
        'export declare function ticks(): AsyncGenerator<Uint8Array, void, ArrayBuffer>;',
      );
      expect(placesOf(root)).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-13] what we put into a consumer slot, and the other slots, are outputs (invalid)',
    () => {
      const root = demoRoot(
        'export declare function pipe(target: WritableStream<ArrayBuffer>): void;',
        'export declare function decode(): TransformStream<Uint8Array, ArrayBuffer>;',
        'export declare function chunks(): Generator<ArrayBuffer>;',
      );
      expect(headlinesOf(root)).toStrictEqual(
        sorted(
          'pipe@1 gives out ArrayBuffer (consumer type argument)',
          'decode@2 gives out ArrayBuffer (return)',
          'chunks@3 gives out ArrayBuffer (return)',
        ),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-14] same-named members of two modules are separate findings (invalid)',
    () => {
      const moduleWith = (reader: string): string =>
        lines(
          'export interface Reply { readonly body: ArrayBuffer; readonly all: Map<string, ArrayBuffer> }',
          `export declare function ${reader}(): Reply;`,
        );
      const root = createFixtureRoot({
        demo: {
          files: {
            'src/a.ts': moduleWith('first'),
            'src/b.ts': moduleWith('second'),
            'src/index.ts': lines(
              "export { first } from './a.ts';",
              "export { second } from './b.ts';",
            ),
          },
        },
      });
      const reported = check(root)
        .map((finding) => `${finding.file} ${placeOf(finding)}`)
        .toSorted();
      expect(reported).toStrictEqual(
        sorted(
          'packages/demo/src/a.ts Reply.all@1',
          'packages/demo/src/a.ts Reply.body@1',
          'packages/demo/src/b.ts Reply.all@1',
          'packages/demo/src/b.ts Reply.body@1',
        ),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-15] an alias that only inputs name is not reported and one that nothing names is (valid, invalid)',
    () => {
      const root = demoRoot(
        'export type InputBuffer = ArrayBuffer;',
        'export type InputChain = InputBuffer;',
        'export declare function send(data: InputChain): void;',
        'export interface Options { readonly head: InputBuffer }',
        'export declare function use(options: Options): void;',
        'export declare function write<T extends InputBuffer>(data: T): void;',
        'export type Raw = SharedArrayBuffer;',
      );
      expect(headlinesOf(root)).toStrictEqual(['Raw@7 gives out SharedArrayBuffer (value)']);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-16] a generic is read as its constraint and default in the direction of its place (invalid, valid, exceptional)',
    () => {
      const root = demoRoot(
        'export declare function read<T extends ArrayBuffer>(): T;',
        'export declare function write<T extends ArrayBuffer>(data: T): void;',
        'export declare function chain<T extends { readonly next: T; readonly raw: SharedArrayBuffer }>(): T;',
        'export declare function free<T>(): T;',
        'export declare function pick<T extends Uint8Array>(data: T): T;',
        'export declare function seeded<T = ArrayBuffer>(): T;',
        'export type Seed = ArrayBuffer;',
        'export declare function plant<T = Seed>(data: T): void;',
        'export declare function later<A = DataView, B = A>(): B;',
      );
      expect(headlinesOf(root)).toStrictEqual(
        sorted(
          'read@1 gives out ArrayBuffer (return)',
          'chain.raw@3 gives out SharedArrayBuffer (property)',
          'seeded@6 gives out ArrayBuffer (return)',
          'later@9 gives out DataView (return)',
        ),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-17] conditional branches and generic mapped templates are read (invalid, valid, exceptional)',
    () => {
      const root = demoRoot(
        'export declare function pick<T>(data: T): T extends string ? SharedArrayBuffer : Uint8Array;',
        'export declare function late<T>(data: T): T extends Promise<infer U> ? U : ArrayBuffer;',
        'export declare function view<T>(data: T): { [K in keyof T]: DataView };',
        'export type Deep<T> = T extends object ? Deep<T[keyof T]> : Buffer;',
        'export declare function deep<T>(): Deep<T>;',
        'export declare function copy<T>(data: T): { [K in keyof T]: Uint8Array };',
        'export type Raw = ArrayBuffer;',
        'export declare function send<T>(data: T extends string ? Raw : never): void;',
        'export type Fill<T, V> = { [K in keyof T]: V };',
        'export declare function fill<T>(data: T): Fill<T, ArrayBuffer>;',
      );
      expect(headlinesOf(root)).toStrictEqual(
        sorted(
          'pick@1 gives out SharedArrayBuffer (return)',
          'late@2 gives out ArrayBuffer (return)',
          'view@3 gives out DataView (return)',
          'deep@5 gives out Buffer (return)',
          'fill@10 gives out ArrayBuffer (return)',
        ),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-18] generic indexed access and utility types are read through defaults and constraints (invalid, valid, exceptional)',
    () => {
      const root = demoRoot(
        'export declare function read<T = { body: ArrayBuffer }, K extends keyof T = keyof T>(): T[K];',
        'export declare function field<T extends { body: SharedArrayBuffer }, K extends keyof T>(key: K): T[K];',
        'export declare function put<T = { body: ArrayBuffer }, K extends keyof T = keyof T>(data: T[K]): void;',
        "export declare function name<T extends { body: ArrayBuffer; name: string } = { body: ArrayBuffer; name: string }, K extends keyof T = 'name'>(): T[K];",
        "export declare function title<T extends { body: ArrayBuffer; title: string }, K extends 'title'>(key: K): T[K];",
        "export declare function raw<T extends { body: DataView; name: string } = { body: DataView; name: string }, K extends keyof T = 'body'>(): T[K];",
        'export declare function item<T extends readonly Buffer[], K extends number>(index: K): T[K];',
        'export declare function size<T extends Uint8Array, K extends number>(index: K): T[K];',
        'export declare function later<T = Promise<ArrayBuffer>>(): Awaited<T>;',
        'export declare function free<T, K extends keyof T>(key: K): T[K];',
        "export declare function label<T extends { [index: number]: ArrayBuffer; [label: `label-${string}`]: string }, K extends 'label-name'>(key: K): T[K];",
        'export declare function slot<T extends { [index: number]: ArrayBuffer; [label: `label-${string}`]: string }, K extends 0>(key: K): T[K];',
        'export declare function entry<T extends { [key: string]: SharedArrayBuffer }, K extends 1>(key: K): T[K];',
        'export declare function tagged<T extends { [index: number]: ArrayBuffer; [label: `label-${string}`]: string }, K extends `label-${string}`>(key: K): T[K];',
        'export declare function labeled<T extends { [name: `label-${string}`]: string; body: ArrayBuffer }, K extends `label-${string}`>(key: K): T[K];',
        "export declare function either<T extends { [name: `label-${string}`]: string; body: ArrayBuffer }, K extends 'body' | `label-${string}`>(key: K): T[K];",
        'declare const tag: unique symbol;',
        'export declare function marked<T extends { [tag]: ArrayBuffer; name: string }, K extends typeof tag>(key: K): T[K];',
        'export declare function first<T extends { 0: ArrayBuffer } = { 0: ArrayBuffer }, K extends number & keyof T = 0>(key?: K): T[K];',
        'export declare function count<T extends { 0: string; body: ArrayBuffer } = { 0: string; body: ArrayBuffer }, K extends number & keyof T = 0>(key?: K): T[K];',
        'declare const other: unique symbol;',
        'export declare function named<T extends { [tag]: string; [other]: ArrayBuffer }, K extends typeof tag>(key: K): T[K];',
        'export declare function slotted<T extends { 0: ArrayBuffer }, K extends number & keyof T>(key: K): T[K];',
        'export declare function part<T extends { [name: `label-${string}`]: ArrayBuffer }, K extends keyof T & string>(key: K): T[K];',
        'export declare function joined<T extends { [name: `${string}-suffix`]: ArrayBuffer }, K extends keyof T & `prefix-${string}`>(key: K): T[K];',
        'export declare function apart<T extends { [name: `other-${string}`]: ArrayBuffer; [label: `prefix-${string}`]: string }, K extends keyof T & `prefix-${string}`>(key: K): T[K];',
        'export declare function distinct<T extends { [name: `other-${number}`]: ArrayBuffer; [label: `prefix-${string}`]: string }, K extends keyof T & `prefix-${string}`>(key: K): T[K];',
        'export declare function ending<T extends { [name: `${number}-end`]: ArrayBuffer; [label: `${string}-tail`]: string }, K extends keyof T & `${string}-tail`>(key: K): T[K];',
        'export declare function interior<T extends { [name: `key-${number}:raw:${number}-end`]: ArrayBuffer; [label: `key-${number}:label:${number}-end`]: string }, K extends keyof T & `key-${number}:label:${number}-end`>(key: K): T[K];',
        'type Sealed = { [name: `${string}-suffix`]: ArrayBuffer; [name: `prefix-${string}`]: never };',
        'export declare function sealed<T extends Sealed, K extends keyof T & `prefix-${string}`>(key: K): T[K];',
        'type Gapped = { [name: `${string}-suffix`]: ArrayBuffer; [name: `prefix-a${string}`]: never };',
        'export declare function gapped<T extends Gapped, K extends keyof T & `prefix-${string}`>(key: K): T[K];',
        'type Shape = { [name: string]: never } & { [name: `prefix-${string}`]: ArrayBuffer };',
        'export declare function shape<T extends Shape, K extends keyof T & `prefix-${string}`>(key: K): T[K];',
      );
      expect(headlinesOf(root)).toStrictEqual(
        sorted(
          'read@1 gives out ArrayBuffer (return)',
          'field@2 gives out SharedArrayBuffer (return)',
          'name@4 gives out ArrayBuffer (return)',
          'raw@6 gives out DataView (return)',
          'item@7 gives out Buffer (return)',
          'joined@25 gives out ArrayBuffer (return)',
          'gapped@33 gives out ArrayBuffer (return)',
          'shape@35 gives out ArrayBuffer (return)',
          'later@9 gives out ArrayBuffer (return)',
          'slot@12 gives out ArrayBuffer (return)',
          'entry@13 gives out SharedArrayBuffer (return)',
          'either@16 gives out ArrayBuffer (return)',
          'marked@18 gives out ArrayBuffer (return)',
          'first@19 gives out ArrayBuffer (return)',
          'slotted@23 gives out ArrayBuffer (return)',
          'part@24 gives out ArrayBuffer (return)',
        ),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-19] a key that partly overlaps a binary index signature reaches it (invalid, valid, exceptional)',
    () => {
      const root = demoRoot(
        'export declare function multi<T extends { [name: `key-${string}-end`]: ArrayBuffer }, K extends keyof T & `key-${number}:a${string}`>(key: K): T[K];',
        'export declare function numbered<T extends { [name: `a${number}b${string}`]: SharedArrayBuffer }, K extends keyof T & `a1${string}`>(key: K): T[K];',
        'export declare function sized<T extends { [name: `n${bigint}${string}`]: DataView }, K extends keyof T & `${string}-x`>(key: K): T[K];',
        'export declare function covered<T extends { [name: `${string}-end`]: ArrayBuffer; [name: `key-${string}`]: never }, K extends keyof T & `key-${number}${string}`>(key: K): T[K];',
        'export declare function plain<T extends { [name: `${string}-suffix`]: string }, K extends keyof T & `prefix-${string}`>(key: K): T[K];',
        'export declare function loose<T extends { [name: string]: unknown; [name: `${string}-suffix`]: ArrayBuffer }, K extends keyof T & `prefix-${string}`>(key: K): T[K];',
        'export declare function wide<T extends { [name: `${string}a${string}b${string}c${string}`]: ArrayBuffer }, K extends keyof T & `${string}d${string}e${string}f${string}`>(key: K): T[K];',
        'export declare function chosen<T extends { [name: string]: unknown; [name: `prefix-${string}`]: string }, K extends keyof T & `prefix-${string}`>(key: K): T[K];',
        'export declare function indexed<T extends { [index: number]: ArrayBuffer; [name: string]: unknown }, K extends number>(key: K): T[K];',
        'export declare function unrelated<T extends { [name: `x-${string}-end`]: ArrayBuffer }, K extends keyof T & `y-${number}:a${string}`>(key: K): T[K];',
      );
      expect(headlinesOf(root)).toStrictEqual(
        sorted(
          'multi@1 gives out ArrayBuffer (return)',
          'numbered@2 gives out SharedArrayBuffer (return)',
          'sized@3 gives out DataView (return)',
          'wide@7 gives out ArrayBuffer (return)',
          'loose@6 gives out ArrayBuffer (return)',
          'indexed@9 gives out ArrayBuffer (return)',
        ),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-20] binary types that a library base carries are findings at our declaration (invalid)',
    () => {
      const root = demoRoot(
        'export declare class Store extends Map<string, ArrayBuffer> {}',
        'export interface Table extends ReadonlyMap<string, Buffer> {}',
        'export declare class Shelf extends Store {}',
        'export declare class Cache<T> extends Map<string, T> {}',
        'export declare function cache(): Cache<SharedArrayBuffer>;',
        'export declare class Groups<T> extends Map<string, readonly T[]> {}',
        'export declare class Views extends Groups<DataView> {}',
        'export declare class Raw extends ArrayBuffer {}',
      );
      expect(headlinesOf(root)).toStrictEqual(
        sorted(
          'Store@1 gives out ArrayBuffer (base type)',
          'Table@2 gives out Buffer (base type)',
          'Cache@4 gives out SharedArrayBuffer (base type)',
          'Groups@6 gives out DataView (base type)',
          'Raw@8 gives out ArrayBuffer (base type)',
        ),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-21] [regression] a library base that gives out no bytes is not a finding (valid)',
    () => {
      const root = demoRoot(
        'export interface Sink extends WritableStream<ArrayBuffer> {}',
        'export declare function sink(): Sink;',
        'export interface Lookup extends ReadonlyMap<string, ArrayBuffer> {}',
        'export declare function use(lookup: Lookup): void;',
        'export declare class Chunk extends Uint8Array<ArrayBuffer> {}',
        'interface Internal { readonly raw: ArrayBuffer; readonly id: string }',
        "export interface Shown extends Omit<Internal, 'raw'> {}",
      );
      expect(placesOf(root)).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-22] [regression] a # member is not read (valid)',
    () => {
      const root = demoRoot(
        'export declare class Store { #raw: ArrayBuffer; readonly size: number }',
      );
      expect(placesOf(root)).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-23] an alias or a type of ours that only the base of an input names is not reported (valid)',
    () => {
      const root = demoRoot(
        'export type InputBuffer = ArrayBuffer;',
        'export interface Lookup extends ReadonlyMap<string, InputBuffer> {}',
        'export declare function use(lookup: Lookup): void;',
        'export type InputTable = ReadonlyMap<string, ArrayBuffer>;',
        'export interface Named extends InputTable {}',
        'export interface Options { readonly raw: ArrayBuffer }',
        'export interface SendOptions extends Options {}',
        'export declare function send(named: Named, options: SendOptions): void;',
      );
      expect(placesOf(root)).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-24] a type argument keeps its own bindings through each base of ours (invalid, valid, exceptional)',
    () => {
      const views = demoRoot(
        'declare class Cache<V> extends Map<string, V> {}',
        'declare class Wrapped<T> extends Cache<readonly T[]> {}',
        'export declare class Views extends Wrapped<DataView> {}',
      );
      expect(headlinesOf(views)).toStrictEqual(['Cache@1 gives out DataView (base type)']);

      const ports = demoRoot(
        'interface Port<W> extends WritableStream<W> {}',
        'export interface Drain<T> extends Port<readonly T[]> {}',
        'export declare function drain(): Drain<ArrayBuffer>;',
        'export declare function fill(target: Drain<Buffer>): void;',
        'type Nested = SharedArrayBuffer | readonly Nested[];',
        'export declare class Loop extends Map<string, Nested> {}',
      );
      expect(headlinesOf(ports)).toStrictEqual(
        sorted(
          'Port@1 gives out Buffer (consumer type argument)',
          'Loop@6 gives out SharedArrayBuffer (base type)',
        ),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-25] [regression] a base of ours that only an input reaches is not a finding (valid)',
    () => {
      const root = demoRoot(
        'export interface Base extends ReadonlyMap<string, ArrayBuffer> {}',
        'export interface Lookup extends Base {}',
        'export declare function use(value: Lookup): void;',
      );
      expect(placesOf(root)).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-26] a base of ours that an input and an output reach is one finding (invalid)',
    () => {
      const root = demoRoot(
        'export interface Base extends ReadonlyMap<string, ArrayBuffer> {}',
        'export interface Lookup extends Base {}',
        'export declare function use(value: Lookup): void;',
        'export declare function find(): Lookup;',
      );
      expect(headlinesOf(root)).toStrictEqual(['Base@1 gives out ArrayBuffer (base type)']);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-27] a merged interface is reported at the declaration that writes the library base (invalid)',
    () => {
      const root = demoRoot(
        'interface Tag { readonly tag: string }',
        'export interface Table extends Tag {}',
        'export interface Table extends ReadonlyMap<string, ArrayBuffer> {}',
      );
      expect(headlinesOf(root)).toStrictEqual(['Table@3 gives out ArrayBuffer (base type)']);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-30] a numeric template key reads a number index signature before a plain string one (invalid, valid)',
    () => {
      const root = demoRoot(
        'export declare function quiet<T extends { [index: number]: never; [name: string]: ArrayBuffer }, K extends keyof T & `${number}`>(key: K): T[K];',
        'export declare function ranked<T extends { [index: number]: ArrayBuffer; [name: string]: unknown }, K extends keyof T & `${number}`>(key: K): T[K];',
        'export declare function lone<T extends { [index: number]: ArrayBuffer }, K extends keyof T & `${number}`>(key: K): T[K];',
      );
      expect(headlinesOf(root)).toStrictEqual(
        sorted('ranked@2 gives out ArrayBuffer (return)', 'lone@3 gives out ArrayBuffer (return)'),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-31] [regression] a number index signature leaves the other numeric template results as they are (invalid)',
    () => {
      const root = demoRoot(
        'export declare function both<T extends { [index: number]: unknown; [name: `${number}`]: ArrayBuffer }, K extends keyof T & `${number}`>(key: K): T[K];',
        'export declare function prefixed<T extends { [index: number]: never; [name: string]: ArrayBuffer }, K extends keyof T & `1${number}`>(key: K): T[K];',
        'export declare function named<T extends { [name: string]: ArrayBuffer }, K extends keyof T & `${number}`>(key: K): T[K];',
      );
      expect(headlinesOf(root)).toStrictEqual(
        sorted(
          'both@1 gives out ArrayBuffer (return)',
          'prefixed@2 gives out ArrayBuffer (return)',
          'named@3 gives out ArrayBuffer (return)',
        ),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-28] [regression] an exported type that only the base of an output names is still read (invalid)',
    () => {
      const dropped = demoRoot(
        'export type Internal = { readonly raw: ArrayBuffer; readonly id: string };',
        "export interface Shown extends Omit<Internal, 'raw'> {}",
        'export declare function show(): Shown;',
      );
      expect(headlinesOf(dropped)).toStrictEqual([
        'Internal.raw@1 gives out ArrayBuffer (property)',
      ]);

      const narrowed = demoRoot(
        'export type Loose = { readonly raw: ArrayBuffer | Uint8Array };',
        'export interface Narrow extends Loose { readonly raw: Uint8Array }',
        'export declare function show(): Narrow;',
        'export interface Wide { readonly raw: SharedArrayBuffer | Uint8Array }',
        'export interface Tight extends Wide { readonly raw: Uint8Array }',
        'export declare function tight(): Tight;',
      );
      expect(headlinesOf(narrowed)).toStrictEqual(
        sorted(
          'Loose.raw@1 gives out ArrayBuffer (property)',
          'Wide.raw@4 gives out SharedArrayBuffer (property)',
        ),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-29] [regression] a string signature that yields to a number or a template signature is not read (valid) @DL-353',
    () => {
      const root = demoRoot(
        'export declare function counted<T extends { [index: number]: string; [name: string]: string | ArrayBuffer }, K extends number>(key: K): T[K];',
        'export declare function prefixed<T extends { [name: string]: string | ArrayBuffer; [name: `prefix-${string}`]: string }, K extends keyof T & `prefix-${string}`>(key: K): T[K];',
      );
      expect(placesOf(root)).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );
});

describe('lint:api/bytes-are-uint8array, the overlap of template keys', () => {
  afterEach(removeFixtureRoots);

  it(
    '[BA-30] an overlap beyond three text placeholders is found, and only when a key proves it (invalid, valid, exceptional)',
    () => {
      const root = demoRoot(
        'export declare function mapped<T extends { [name: `id-${Uppercase<string>}`]: ArrayBuffer }, K extends keyof T & `i${string}-A${string}`>(key: K): T[K];',
        'export declare function loosened<T extends { [name: `${any}-raw`]: ArrayBuffer }, K extends keyof T & `raw${string}w`>(key: K): T[K];',
        'export declare function digits<T extends { [name: `v${number}`]: ArrayBuffer }, K extends keyof T & `${string}1${string}2${string}3${string}`>(key: K): T[K];',
        'export declare function pointed<T extends { [name: `${number}`]: ArrayBuffer }, K extends keyof T & `${string}.${string}`>(key: K): T[K];',
        'export declare function ordered<T extends { [name: `${string}a${string}b${string}c${string}`]: ArrayBuffer; [name: `${string}a${string}d${string}`]: string }, K extends keyof T & `${string}d${string}e${string}f${string}`>(key: K): T[K];',
        'export declare function shut<T extends { [name: `${string}a${string}b${string}c${string}`]: ArrayBuffer; [name: `z${string}`]: never }, K extends keyof T & `z${string}d${string}e${string}f${string}`>(key: K): T[K];',
        'export declare function worded<T extends { [name: `v${number}`]: ArrayBuffer }, K extends keyof T & `${string}y${string}z${string}w${string}`>(key: K): T[K];',
        'export declare function cased<T extends { [name: `id-${Uppercase<string>}`]: ArrayBuffer }, K extends keyof T & `id-a${string}`>(key: K): T[K];',
        'export declare function named<T extends { [name: `n${bigint}`]: ArrayBuffer; n1: never }, K extends keyof T & `${string}1`>(key: K): T[K];',
        'export declare function binary<T extends { [name: `${number}`]: ArrayBuffer }, K extends keyof T & `0b${string}`>(key: K): T[K];',
        'export declare function octal<T extends { [name: `${number}`]: ArrayBuffer }, K extends keyof T & `0o${string}`>(key: K): T[K];',
        'export declare function coded<T extends { [name: `n${bigint}`]: ArrayBuffer }, K extends keyof T & `n0b${string}`>(key: K): T[K];',
        `export declare function thronged<T extends { [name: \`\${string}1\${string}2\${string}3\${string}\`]: ArrayBuffer; ${CROWD} }, K extends keyof T & \`\${string}4\${string}5\${string}6\${string}\`>(key: K): T[K];`,
        'export declare function padded<T extends { [name: `${number}-${Uppercase<string>}`]: ArrayBuffer }, K extends keyof T & ` ${string}1${string}2${string}A${string}`>(key: K): T[K];',
      );
      expect(headlinesOf(root)).toStrictEqual(
        sorted(
          'mapped@1 gives out ArrayBuffer (return)',
          'loosened@2 gives out ArrayBuffer (return)',
          'digits@3 gives out ArrayBuffer (return)',
          'pointed@4 gives out ArrayBuffer (return)',
          'ordered@5 gives out ArrayBuffer (return)',
          'named@9 gives out ArrayBuffer (return)',
          'binary@10 gives out ArrayBuffer (return)',
          'octal@11 gives out ArrayBuffer (return)',
          'coded@12 gives out ArrayBuffer (return)',
          'thronged@13 gives out ArrayBuffer (return)',
          'padded@14 gives out ArrayBuffer (return)',
        ),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-31] [regression] an overlap next to ten other signatures, with a space as the number, or with an intersection as the signature stays found (invalid)',
    () => {
      const root = demoRoot(
        `export declare function crowded<T extends { [name: \`\${string}-suffix\`]: ArrayBuffer; ${CROWD} }, K extends keyof T & \`prefix-\${string}\`>(key: K): T[K];`,
        'export declare function spaced<T extends { [name: `${number}px`]: ArrayBuffer }, K extends keyof T & ` ${string}`>(key: K): T[K];',
        'export declare function crossed<T extends { [name: `x${string}` & `${string}x`]: ArrayBuffer }, K extends keyof T & `${string}-${string}`>(key: K): T[K];',
      );
      expect(headlinesOf(root)).toStrictEqual(
        sorted(
          'crowded@1 gives out ArrayBuffer (return)',
          'spaced@2 gives out ArrayBuffer (return)',
          'crossed@3 gives out ArrayBuffer (return)',
        ),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-4127-1] [regression] a number signature takes a numeric key before a template signature (valid, invalid)',
    () => {
      const root = demoRoot(
        'export declare function counted<T extends { [index: number]: never; [name: `1${string}`]: ArrayBuffer }, K extends keyof T & `${number}`>(key: K): T[K];',
        'export declare function ranked<T extends { [index: number]: never; [name: `1${bigint}`]: ArrayBuffer }, K extends keyof T & `${number}`>(key: K): T[K];',
        'export declare function uncounted<T extends { [name: `1${string}`]: ArrayBuffer }, K extends keyof T & `${number}`>(key: K): T[K];',
      );
      expect(headlinesOf(root)).toStrictEqual(['uncounted@3 gives out ArrayBuffer (return)']);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-4127-2] a broad template key reaches a signature that takes one of its keys alone (invalid, valid)',
    () => {
      const root = demoRoot(
        'export declare function opened<T extends { [name: string]: unknown; [name: `prefix-a${string}`]: ArrayBuffer }, K extends keyof T & `prefix-${string}`>(key: K): T[K];',
        'export declare function fallback<T extends { [name: string]: ArrayBuffer; [name: `prefix-a${string}`]: never }, K extends keyof T & `prefix-${string}`>(key: K): T[K];',
        'export declare function split<T extends { [name: `prefix-a${string}`]: string; [name: `prefix-b${string}`]: ArrayBuffer }, K extends keyof T & `prefix-${string}`>(key: K): T[K];',
        'export declare function masked<T extends { [name: `prefix-${string}`]: never } & { [name: `prefix-a${string}`]: ArrayBuffer }, K extends keyof T & `prefix-${string}`>(key: K): T[K];',
        'export declare function hidden<T extends { [name: string]: unknown; [name: `prefix-a${string}`]: string }, K extends keyof T & `prefix-${string}`>(key: K): T[K];',
      );
      expect(headlinesOf(root)).toStrictEqual(
        sorted(
          'opened@1 gives out ArrayBuffer (return)',
          'fallback@2 gives out ArrayBuffer (return)',
          'split@3 gives out ArrayBuffer (return)',
        ),
      );
    },
    CHECK_TIMEOUT_MS,
  );
});

describe('lint:api/bytes-are-uint8array, a property beside the shared keys', () => {
  afterEach(removeFixtureRoots);

  it(
    '[BA-32] [regression] a property takes only its own key in an overlap (invalid, valid)',
    () => {
      const root = demoRoot(
        "export declare function taken<T extends { [name: `${string}-suffix`]: ArrayBuffer; 'prefix--suffix': never }, K extends keyof T & `prefix-${string}`>(key: K): T[K];",
        "export declare function crowded<T extends { [name: `${string}-suffix`]: ArrayBuffer; 'prefix--suffix': never; 'prefix-x-suffix': never }, K extends keyof T & `prefix-${string}`>(key: K): T[K];",
        "export declare function covered<T extends { [name: `${string}-suffix`]: ArrayBuffer; [name: `prefix-${string}`]: never; 'prefix--suffix': never }, K extends keyof T & `prefix-${string}`>(key: K): T[K];",
        "export declare function sole<T extends { [name: `foo${bigint}z`]: ArrayBuffer; 'foo0z': never }, K extends keyof T & `foo0z${string}`>(key: K): T[K];",
      );
      expect(headlinesOf(root)).toStrictEqual(
        sorted(
          'taken@1 gives out ArrayBuffer (return)',
          'crowded@2 gives out ArrayBuffer (return)',
        ),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BA-33] [regression] a large object exposes the binary output with the first shared key free or taken (invalid)',
    () => {
      const fields = Array.from({ length: 160_000 }, (_, index) => `f${String(index)}: never;`);
      const largeRoot = (own: string): string =>
        demoRoot(
          `export declare function large<T extends { [name: \`\${string}-suffix\`]: ArrayBuffer; ${own} ${fields.join(' ')} }, K extends keyof T & \`prefix-\${string}\`>(key: K): T[K];`,
        );
      const headlines = ['large@1 gives out ArrayBuffer (return)'];
      expect(headlinesOf(largeRoot(''))).toStrictEqual(headlines);
      expect(headlinesOf(largeRoot("'prefix--suffix': never;"))).toStrictEqual(headlines);
    },
    CHECK_TIMEOUT_MS,
  );
});
