import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import {
  API_RULES,
  checkRepository,
  formatFinding,
  publicEntries,
  readPublicApi,
} from '../lint-api.ts';
import type { ApiFinding } from '../lint-api.ts';
import { publicCallables, syncTwinNaming } from '../lint-api/sync-twin-naming.ts';
import { createFixtureRoot, removeFixtureRoots } from './support/lint-api-root.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
// Each case builds a TypeScript program; the default timeout is too short on a loaded runner.
const CHECK_TIMEOUT_MS = 60_000;
const INDEX_FILE = 'packages/demo/src/index.ts';
const REPOSITORY_FLOOR = 100;

const lines = (...rows: readonly string[]): string => `${rows.join('\n')}\n`;

/** A root whose only package is "demo" with the given lines as its entry. */
const demoRoot = (...rows: readonly string[]): string =>
  createFixtureRoot({ demo: lines(...rows) });

const check = (root: string): readonly ApiFinding[] =>
  checkRepository(root, [syncTwinNaming]).findings;

const callableNames = (root: string): readonly string[] =>
  publicCallables(readPublicApi(root, publicEntries(root))).map(({ name }) => name);

/** The names of the findings, after checking that each one comes from this rule. */
function findingNames(findings: readonly ApiFinding[]): readonly string[] {
  expect(findings.map(({ rule }) => rule)).toStrictEqual(findings.map(() => 'sync-twin-naming'));
  return findings.map(({ name }) => name);
}

function findingOf(findings: readonly ApiFinding[], name: string): ApiFinding {
  const found = findings.find((finding) => finding.name === name);
  if (found === undefined) throw new Error(`no finding names ${name}`);
  return found;
}

const messageOf = (findings: readonly ApiFinding[], name: string): string =>
  findingOf(findings, name).message;

const missingFrom = (names: readonly string[], wanted: readonly string[]): readonly string[] =>
  wanted.filter((name) => !names.includes(name));

const holdingAny = (names: readonly string[], parts: readonly string[]): readonly string[] =>
  names.filter((name) => parts.some((part) => name.includes(part)));

describe('lint:api/sync-twin-naming', () => {
  afterEach(removeFixtureRoots);

  it(
    '[TW-01] a function whose name ends in Sync is a finding (invalid)',
    () => {
      const findings = check(
        demoRoot('export function readSync(path: string): string { return path; }'),
      );
      const message = messageOf(findings, 'readSync');
      // The five fields of AC 1 only, so fields that a later issue adds do not break this case.
      const reported = findings.map((finding) => {
        const { rule, file, line, name } = finding;
        return { rule, file, line, name, message: finding.message };
      });
      expect(reported).toStrictEqual([
        { rule: 'sync-twin-naming', file: INDEX_FILE, line: 1, name: 'readSync', message },
      ]);
      expect(message).toContain('tryRead');
      expect(message).toContain('PC-031');
      const prefix = `${INDEX_FILE}:1: lint:api/sync-twin-naming readSync:`;
      expect(formatFinding(findingOf(findings, 'readSync')).slice(0, prefix.length)).toBe(prefix);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[TW-02] a function-typed constant whose name ends in Sync is a finding (invalid)',
    () => {
      const findings = check(demoRoot('export const flushSync = (): void => {};'));
      expect(findingNames(findings)).toStrictEqual(['flushSync']);
      expect(messageOf(findings, 'flushSync')).toContain('tryFlush');
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[TW-03] members whose names end in Sync are findings (invalid)',
    () => {
      const findings = check(
        demoRoot(
          'export interface Channel<T> { closeSync(): void; drainSync?: () => readonly T[] }',
          'export declare class Pool { releaseSync(): void }',
        ),
      );
      expect(findingNames(findings)).toStrictEqual([
        'Channel.closeSync',
        'Channel.drainSync',
        'Pool.releaseSync',
      ]);
      expect(messageOf(findings, 'Channel.closeSync')).toContain('tryClose');
      expect(messageOf(findings, 'Channel.drainSync')).toContain('tryDrain');
      expect(messageOf(findings, 'Pool.releaseSync')).toContain('tryRelease');
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[TW-04] a try member that returns a promise is a finding (invalid)',
    () => {
      const findings = check(demoRoot('export interface Mailbox { tryLater(): Promise<boolean> }'));
      expect(findingNames(findings)).toStrictEqual(['Mailbox.tryLater']);
      expect(messageOf(findings, 'Mailbox.tryLater')).toContain('returns a promise');
      expect(messageOf(findings, 'Mailbox.tryLater')).toContain('PC-031');
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[TW-05] a thenable result and a union that holds a promise are findings (invalid)',
    () => {
      const findings = check(
        demoRoot(
          'export interface Mailbox { tryThen(): PromiseLike<number | undefined>; tryEither(): boolean | Promise<boolean> }',
        ),
      );
      expect(findingNames(findings)).toStrictEqual(['Mailbox.tryThen', 'Mailbox.tryEither']);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[TW-06] an overloaded try function with a waiting overload gets one finding (invalid)',
    () => {
      const findings = check(
        demoRoot(
          'export function tryMaybe(input: string): boolean;',
          'export function tryMaybe(input: number): Promise<boolean>;',
          "export function tryMaybe(input: string | number): boolean | Promise<boolean> { return typeof input === 'string' || Promise.resolve(true); }",
        ),
      );
      expect(findingNames(findings)).toStrictEqual(['tryMaybe']);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[TW-07] try twins that return at once pass (valid)',
    () => {
      const root = demoRoot(
        'export interface Permit { release(): void }',
        'export interface Channel<T> { trySend(value: T): boolean; tryReceive(): T | undefined; tryReceiveAll(options?: { readonly max?: number }): readonly T[] }',
        'export interface Semaphore { tryAcquire(): Permit | undefined }',
      );
      expect(check(root)).toStrictEqual([]);
      expect(
        missingFrom(callableNames(root), [
          'Channel.trySend',
          'Channel.tryReceive',
          'Channel.tryReceiveAll',
          'Semaphore.tryAcquire',
        ]),
      ).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[TW-08] names that only look like a twin pass (valid)',
    () => {
      const root = demoRoot(
        'export interface Jobs { retry(): Promise<void>; retryIf?: (value: number) => boolean; trial(): Promise<void>; tryhard(): Promise<void>; syncState(): Promise<void>; entry(): Promise<void>; tryRaw(): unknown; resync(): void; async(): void }',
      );
      expect(check(root)).toStrictEqual([]);
      expect(
        missingFrom(callableNames(root), [
          'Jobs.retry',
          'Jobs.retryIf',
          'Jobs.trial',
          'Jobs.tryhard',
          'Jobs.syncState',
          'Jobs.entry',
          'Jobs.tryRaw',
          'Jobs.resync',
          'Jobs.async',
        ]),
      ).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[TW-09] things that cannot be called are not checked (valid)',
    () => {
      const root = demoRoot(
        'export interface Flags { readonly trySomething: boolean; readonly lastSync: number }',
        "export type Sync = 'on' | 'off';",
        'export const tryCount = 3;',
        'export declare class ReadSync {}',
      );
      expect(check(root)).toStrictEqual([]);
      const excluded = new Set([
        'Flags.trySomething',
        'Flags.lastSync',
        'tryCount',
        'Sync',
        'ReadSync',
      ]);
      expect(callableNames(root).filter((name) => excluded.has(name))).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[TW-10] members declared in an installed package or in the TypeScript library are not ours (exceptional)',
    () => {
      const root = createFixtureRoot({
        demo: {
          files: {
            'node_modules/fake-host/package.json': '{"name":"fake-host","types":"./index.d.ts"}',
            'node_modules/fake-host/index.d.ts': lines(
              'export interface HostFs { readSync(): string; tryOpen(): Promise<void> }',
            ),
            'src/index.ts': lines(
              "import type { HostFs } from 'fake-host';",
              'export interface MirroredFs extends HostFs {}',
              'export interface OwnFs extends HostFs { writeSync(): void }',
              'export type Label = string;',
            ),
          },
        },
      });
      expect(findingNames(check(root))).toStrictEqual(['OwnFs.writeSync']);
      const names = callableNames(root);
      expect(names).toContain('OwnFs.writeSync');
      expect(names.filter((name) => /^(MirroredFs|Label)\./.test(name))).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[TW-11] the repository passes, and the rule has seen its callables (valid)',
    () => {
      expect(check(REPO_ROOT).map(formatFinding)).toStrictEqual([]);
      const names = callableNames(REPO_ROOT);
      expect(names.length).toBeGreaterThanOrEqual(REPOSITORY_FLOOR);
      expect(
        missingFrom(names, ['run', 'retry', 'memo', 'fakeClock', 'wire', 'airlock', 'Scope.spawn']),
      ).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it('[TW-12] the rule is registered with the runner (valid)', () => {
    expect(API_RULES).toContain(syncTwinNaming);
    expect(syncTwinNaming.id).toBe('sync-twin-naming');
  });

  it(
    '[TW-13] public static members of a class are checked, hidden members are not (invalid and valid)',
    () => {
      const root = demoRoot(
        'class Base {',
        '  static closeSync(): void {}',
        '}',
        'export class Vault extends Base {',
        '  private releaseSync(): void {}',
        '  protected tryOpen(): Promise<void> { return Promise.resolve(); }',
        '  #flushSync(): void {}',
        '  private static dropSync(): void {}',
        '  protected static tryDrop(): Promise<void> { return Promise.resolve(); }',
        '  static #purgeSync(): void {}',
        '  private hideSync = (): void => {};',
        '  static readSync(): void {}',
        '  static tryLoad(): Promise<void> { return Promise.resolve(); }',
        '  static wipeSync: () => void = () => {};',
        '  use(): void { this.#flushSync(); Vault.#purgeSync(); }',
        '}',
      );
      expect(findingNames(check(root))).toStrictEqual([
        'Vault.closeSync',
        'Vault.readSync',
        'Vault.tryLoad',
        'Vault.wipeSync',
      ]);
      const names = callableNames(root);
      expect(names).toContain('Vault.use');
      expect(
        holdingAny(names, [
          'releaseSync',
          'tryOpen',
          'flushSync',
          'dropSync',
          'tryDrop',
          'purgeSync',
          'hideSync',
        ]),
      ).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[TW-14] every public name is judged on its own, and a type-only export is not callable (invalid and valid)',
    () => {
      const root = createFixtureRoot({
        demo: {
          files: {
            'src/factory.ts': lines(
              "export function openSync(path: string): Promise<boolean> { return Promise.resolve(path !== ''); }",
              'export class Pool { releaseSync(): void {}',
              '  static drainSync(): void {} }',
            ),
            'src/mid.ts': lines("export type { openSync as shutSync } from './factory.ts';"),
            'src/index.ts': lines(
              "export type { openSync, Pool } from './factory.ts';",
              "export { openSync as start, openSync as tryStart } from './factory.ts';",
              "export { shutSync } from './mid.ts';",
            ),
            'src/extra.ts': lines("export { openSync as tryStart } from './factory.ts';"),
          },
          exports: { '.': './src/index.ts', './extra': './src/extra.ts' },
        },
      });
      expect(findingNames(check(root))).toStrictEqual(['tryStart', 'Pool.releaseSync']);
      expect(callableNames(root).toSorted()).toStrictEqual([
        'Pool.releaseSync',
        'start',
        'tryStart',
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[TW-15] the suffix and the prefix are read from the raw name (invalid and valid)',
    () => {
      const root = demoRoot(
        'export function parseURLSync(text: string): string { return text; }',
        'export function tryReadSync(): void {}',
        'export function Sync(): void {}',
        "export interface Keys { 'file.Sync'(): void; 'Sync'(): void }",
      );
      const findings = check(root);
      expect(findingNames(findings)).toStrictEqual([
        'parseURLSync',
        'tryReadSync',
        'Keys.file.Sync',
      ]);
      expect(messageOf(findings, 'parseURLSync')).toContain('tryParseURL');
      expect(messageOf(findings, 'tryReadSync')).toContain('tryRead');
      expect(messageOf(findings, 'tryReadSync')).not.toContain('tryTryRead');
      expect(missingFrom(callableNames(root), ['Sync', 'Keys.Sync'])).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[TW-16] members of exported objects are checked (invalid and valid)',
    () => {
      const root = demoRoot(
        "export const Files = { readSync: (): string => '', tryOpen: async (): Promise<void> => {}, trySize: (): number => 1, limit: 3 };",
        'interface Hidden { flushSync(): void }',
        'export declare const shared: Hidden; export declare const maybe: Hidden | undefined;',
        'export const NAMES: readonly string[] = [];',
        'export const table: Readonly<Record<string, () => void>> = {};',
      );
      expect(findingNames(check(root))).toStrictEqual([
        'Files.readSync',
        'Files.tryOpen',
        'shared.flushSync',
        'maybe.flushSync',
      ]);
      expect(callableNames(root).toSorted()).toStrictEqual([
        'Files.readSync',
        'Files.tryOpen',
        'Files.trySize',
        'maybe.flushSync',
        'shared.flushSync',
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[TW-17] a callable or a result that may be null or absent is still checked (invalid and valid)',
    () => {
      const root = demoRoot(
        'export declare const tryStart: (() => Promise<boolean>) | null;',
        "export interface Loader { tryLoad?: (() => Promise<void>) | null; trySize: (() => number) | null; tryPeek(): Promise<void> | null; tryOpen(): { then?: PromiseLike<string>['then'] }; tryMixed(): { then: PromiseLike<string>['then'] | false }; tryLabel(): { then?: string }; tryFlag(): { then: string | false } }",
      );
      expect(findingNames(check(root))).toStrictEqual([
        'tryStart',
        'Loader.tryLoad',
        'Loader.tryPeek',
        'Loader.tryOpen',
        'Loader.tryMixed',
      ]);
      expect(callableNames(root).toSorted()).toStrictEqual([
        'Loader.tryFlag',
        'Loader.tryLabel',
        'Loader.tryLoad',
        'Loader.tryMixed',
        'Loader.tryOpen',
        'Loader.tryPeek',
        'Loader.trySize',
        'tryStart',
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[TW-18] [regression] a name that only a type-only wildcard carries is not callable (valid and invalid)',
    () => {
      const factory = lines(
        'export class Factory { constructor(seed: number) {} build(): void {} }',
        'export function make(name: string): void {}',
        'export function readSync(path: string): string { return path; }',
      );
      const rootWith = (entry: string): string =>
        createFixtureRoot({
          demo: { files: { 'src/index.ts': entry, 'src/factory.ts': factory } },
        });

      const typeOnly = rootWith("export type * from './factory.ts';\n");
      expect(findingNames(check(typeOnly))).toStrictEqual([]);
      expect(callableNames(typeOnly)).toStrictEqual(['Factory.build']);

      const valued = rootWith("export * from './factory.ts';\n");
      expect(findingNames(check(valued))).toStrictEqual(['readSync']);
    },
    CHECK_TIMEOUT_MS,
  );
});
