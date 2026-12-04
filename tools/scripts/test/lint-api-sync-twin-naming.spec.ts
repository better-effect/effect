/*
Feature: lint:api/sync-twin-naming: a non-waiting twin takes the try prefix, never a Sync suffix, and does not return a promise (PC-031, PC-027)
  The rule reads what the published packages expose and checks the names of everything a consumer can call.
  1. Each entry of the public view is read; an entry without a source file or a module is passed over.
  2. Every export of an entry is taken under its public name, with re-exports followed to their target. An export is a value unless a step of its alias chain is type-only.
  3. A value export that is a function or a variable is a callable under its own name when its type, without null and undefined, can be called.
  4. Members are read one level deep: instance members of an interface, class or type alias (type-only exports too), public static members of a class exported as a value, inherited ones included, and members of the object in a variable exported as a value, with null and undefined removed from its type. A member is a callable named "<export>.<member>" when it is declared in our own files (not in a TypeScript default library or a node_modules folder), is not private, protected or "#", and its type, without null and undefined, can be called. Its raw name is the declared property name.
  5. One declaration under one public name is listed once; two public names of one declaration are two callables.
  6. Each callable has the file of its declaration, relative to the root, and the 1-based line of the declared name.
  7. A raw name that ends in "Sync" after at least one character is a finding. Otherwise a raw name that is "try" followed by a capital or a digit is a finding when a call signature returns a thenable: a type that, itself or in a member of its union, has a "then" property whose type, or a member of whose union, can be called. any and unknown are not thenable. A callable gets at most one finding.
  8. The message of a Sync name proposes the try name: the name without "Sync", with "try" put in front and the next letter in capitals unless the prefix is already there. The message of a waiting try name says that it returns a promise. Both name PC-031.

  Unless a step says otherwise, a temporary root holds the repository's tsconfig.base.json and a package "demo" with the export shape of a real package, and a Given line is a line of packages/demo/src/index.ts. "The rule runs" means the check of the root with this rule only, and every finding has the rule "sync-twin-naming". "The callable names" are the names the rule lists for the same root.

  Scenario: [TW-01] a function whose name ends in Sync is a finding (invalid)
    Given src/index.ts line 1 is "export function readSync(path: string): string { return path; }"
    When the rule runs
    Then there is exactly one finding, with the rule "sync-twin-naming", the file "packages/demo/src/index.ts", line 1 and the name "readSync"
    And its message contains "tryRead" and "PC-031"
    And the finding prints starting with "packages/demo/src/index.ts:1: lint:api/sync-twin-naming readSync:"

  Scenario: [TW-02] a function-typed constant whose name ends in Sync is a finding (invalid)
    Given src/index.ts line 1 is "export const flushSync = (): void => {};"
    When the rule runs
    Then the finding names are exactly "flushSync"
    And its message contains "tryFlush"

  Scenario: [TW-03] members whose names end in Sync are findings (invalid)
    Given src/index.ts line 1 is "export interface Channel<T> { closeSync(): void; drainSync?: () => readonly T[] }"
    And line 2 is "export declare class Pool { releaseSync(): void }"
    When the rule runs
    Then the finding names are exactly "Channel.closeSync", "Channel.drainSync" and "Pool.releaseSync"
    And their messages contain "tryClose", "tryDrain" and "tryRelease" in this order

  Scenario: [TW-04] a try member that returns a promise is a finding (invalid)
    Given src/index.ts line 1 is "export interface Mailbox { tryLater(): Promise<boolean> }"
    When the rule runs
    Then the finding names are exactly "Mailbox.tryLater"
    And its message contains "returns a promise" and "PC-031"

  Scenario: [TW-05] a thenable result and a union that holds a promise are findings (invalid)
    Given src/index.ts line 1 is "export interface Mailbox { tryThen(): PromiseLike<number | undefined>; tryEither(): boolean | Promise<boolean> }"
    When the rule runs
    Then the finding names are exactly "Mailbox.tryThen" and "Mailbox.tryEither"

  Scenario: [TW-06] an overloaded try function with a waiting overload gets one finding (invalid)
    Given src/index.ts line 1 is "export function tryMaybe(input: string): boolean;"
    And line 2 is "export function tryMaybe(input: number): Promise<boolean>;"
    And line 3 is "export function tryMaybe(input: string | number): boolean | Promise<boolean> { return typeof input === 'string' || Promise.resolve(true); }"
    When the rule runs
    Then the finding names are exactly "tryMaybe"

  Scenario: [TW-07] try twins that return at once pass (valid)
    Given src/index.ts line 1 is "export interface Permit { release(): void }"
    And line 2 is "export interface Channel<T> { trySend(value: T): boolean; tryReceive(): T | undefined; tryReceiveAll(options?: { readonly max?: number }): readonly T[] }"
    And line 3 is "export interface Semaphore { tryAcquire(): Permit | undefined }"
    When the rule runs
    Then there is no finding
    And the callable names contain "Channel.trySend", "Channel.tryReceive", "Channel.tryReceiveAll" and "Semaphore.tryAcquire"

  Scenario: [TW-08] names that only look like a twin pass (valid)
    Given src/index.ts line 1 is "export interface Jobs { retry(): Promise<void>; retryIf?: (value: number) => boolean; trial(): Promise<void>; tryhard(): Promise<void>; syncState(): Promise<void>; entry(): Promise<void>; tryRaw(): unknown; resync(): void; async(): void }"
    When the rule runs
    Then there is no finding
    And the callable names contain "Jobs.retry", "Jobs.retryIf", "Jobs.trial", "Jobs.tryhard", "Jobs.syncState", "Jobs.entry", "Jobs.tryRaw", "Jobs.resync" and "Jobs.async"

  Scenario: [TW-09] things that cannot be called are not checked (valid)
    Given src/index.ts line 1 is "export interface Flags { readonly trySomething: boolean; readonly lastSync: number }"
    And line 2 is "export type Sync = 'on' | 'off';"
    And line 3 is "export const tryCount = 3;"
    And line 4 is "export declare class ReadSync {}"
    When the rule runs
    Then there is no finding
    And no callable name is "Flags.trySomething", "Flags.lastSync", "tryCount", "Sync" or "ReadSync"

  Scenario: [TW-10] members declared in an installed package or in the TypeScript library are not ours (exceptional)
    Given the package "demo" has the file node_modules/fake-host/package.json with the text
      """
      {"name":"fake-host","types":"./index.d.ts"}
      """
    And the file node_modules/fake-host/index.d.ts with the line "export interface HostFs { readSync(): string; tryOpen(): Promise<void> }"
    And src/index.ts line 1 is "import type { HostFs } from 'fake-host';"
    And line 2 is "export interface MirroredFs extends HostFs {}"
    And line 3 is "export interface OwnFs extends HostFs { writeSync(): void }"
    And line 4 is "export type Label = string;"
    When the rule runs
    Then the finding names are exactly "OwnFs.writeSync"
    And no callable name starts with "MirroredFs." or "Label."

  Scenario: [TW-11] the repository passes, and the rule has seen its callables (valid)
    Given the repository at the head of the branch
    When the check runs on the repository with this rule only
    Then the formatted findings are an empty list
    And there are at least 100 callable names
    And they contain "run", "retry", "memo", "fakeClock", "wire", "airlock" and "Scope.spawn"

  Scenario: [TW-12] the rule is registered with the runner (valid)
    Given the default rules of the runner
    When they are read
    Then they contain this rule
    And the id of the rule is "sync-twin-naming"

  Scenario: [TW-13] public static members of a class are checked, hidden members are not (invalid and valid)
    Given src/index.ts holds the lines
      """
      class Base {
        static closeSync(): void {}
      }
      export class Vault extends Base {
        private releaseSync(): void {}
        protected tryOpen(): Promise<void> { return Promise.resolve(); }
        #flushSync(): void {}
        private static dropSync(): void {}
        protected static tryDrop(): Promise<void> { return Promise.resolve(); }
        static #purgeSync(): void {}
        private hideSync = (): void => {};
        static readSync(): void {}
        static tryLoad(): Promise<void> { return Promise.resolve(); }
        static wipeSync: () => void = () => {};
        use(): void { this.#flushSync(); Vault.#purgeSync(); }
      }
      """
    When the rule runs
    Then the finding names are exactly "Vault.closeSync", "Vault.readSync", "Vault.tryLoad" and "Vault.wipeSync"
    And no callable name contains "releaseSync", "tryOpen", "flushSync", "dropSync", "tryDrop", "purgeSync" or "hideSync"

  Scenario: [TW-14] every public name is judged on its own, and a type-only export is not callable (invalid and valid)
    Given the package "demo" exports "." from src/index.ts and "./extra" from src/extra.ts
    And src/factory.ts line 1 is "export function openSync(path: string): Promise<boolean> { return Promise.resolve(path !== ''); }"
    And its line 2 is "export class Pool { releaseSync(): void {}"
    And its line 3 is "  static drainSync(): void {} }"
    And src/mid.ts line 1 is "export type { openSync as shutSync } from './factory.ts';"
    And src/index.ts line 1 is "export type { openSync, Pool } from './factory.ts';"
    And its line 2 is "export { openSync as start, openSync as tryStart } from './factory.ts';"
    And its line 3 is "export { shutSync } from './mid.ts';"
    And src/extra.ts line 1 is "export { openSync as tryStart } from './factory.ts';"
    When the rule runs
    Then the finding names are exactly "tryStart" and "Pool.releaseSync"
    And the sorted callable names are exactly "Pool.releaseSync", "start" and "tryStart"

  Scenario: [TW-15] the suffix and the prefix are read from the raw name (invalid and valid)
    Given src/index.ts line 1 is "export function parseURLSync(text: string): string { return text; }"
    And line 2 is "export function tryReadSync(): void {}"
    And line 3 is "export function Sync(): void {}"
    And line 4 is "export interface Keys { 'file.Sync'(): void; 'Sync'(): void }"
    When the rule runs
    Then the finding names are exactly "parseURLSync", "tryReadSync" and "Keys.file.Sync"
    And the message of "parseURLSync" contains "tryParseURL"
    And the message of "tryReadSync" contains "tryRead" and not "tryTryRead"
    And the callable names contain "Sync" and "Keys.Sync"

  Scenario: [TW-16] members of exported objects are checked (invalid and valid)
    Given src/index.ts line 1 is "export const Files = { readSync: (): string => '', tryOpen: async (): Promise<void> => {}, trySize: (): number => 1, limit: 3 };"
    And line 2 is "interface Hidden { flushSync(): void }"
    And line 3 is "export declare const shared: Hidden; export declare const maybe: Hidden | undefined;"
    And line 4 is "export const NAMES: readonly string[] = [];"
    And line 5 is "export const table: Readonly<Record<string, () => void>> = {};"
    When the rule runs
    Then the finding names are exactly "Files.readSync", "Files.tryOpen", "shared.flushSync" and "maybe.flushSync"
    And the sorted callable names are exactly "Files.readSync", "Files.tryOpen", "Files.trySize", "maybe.flushSync" and "shared.flushSync"

  Scenario: [TW-17] a callable or a result that may be null or absent is still checked (invalid and valid)
    Given src/index.ts line 1 is "export declare const tryStart: (() => Promise<boolean>) | null;"
    And line 2 is "export interface Loader { tryLoad?: (() => Promise<void>) | null; trySize: (() => number) | null; tryPeek(): Promise<void> | null; tryOpen(): { then?: PromiseLike<string>['then'] }; tryMixed(): { then: PromiseLike<string>['then'] | false }; tryLabel(): { then?: string }; tryFlag(): { then: string | false } }"
    When the rule runs
    Then the finding names are exactly "tryStart", "Loader.tryLoad", "Loader.tryPeek", "Loader.tryOpen" and "Loader.tryMixed"
    And the sorted callable names are exactly "Loader.tryFlag", "Loader.tryLabel", "Loader.tryLoad", "Loader.tryMixed", "Loader.tryOpen", "Loader.tryPeek", "Loader.trySize" and "tryStart"

Unit tests are generated from this BDD description.
*/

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
  expect(findings.map(({ rule }) => rule)).toEqual(findings.map(() => 'sync-twin-naming'));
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
      expect(reported).toEqual([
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
      expect(findingNames(findings)).toEqual(['flushSync']);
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
      expect(findingNames(findings)).toEqual([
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
      expect(findingNames(findings)).toEqual(['Mailbox.tryLater']);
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
      expect(findingNames(findings)).toEqual(['Mailbox.tryThen', 'Mailbox.tryEither']);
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
      expect(findingNames(findings)).toEqual(['tryMaybe']);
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
      expect(check(root)).toEqual([]);
      expect(
        missingFrom(callableNames(root), [
          'Channel.trySend',
          'Channel.tryReceive',
          'Channel.tryReceiveAll',
          'Semaphore.tryAcquire',
        ]),
      ).toEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[TW-08] names that only look like a twin pass (valid)',
    () => {
      const root = demoRoot(
        'export interface Jobs { retry(): Promise<void>; retryIf?: (value: number) => boolean; trial(): Promise<void>; tryhard(): Promise<void>; syncState(): Promise<void>; entry(): Promise<void>; tryRaw(): unknown; resync(): void; async(): void }',
      );
      expect(check(root)).toEqual([]);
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
      ).toEqual([]);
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
      expect(check(root)).toEqual([]);
      const excluded = new Set([
        'Flags.trySomething',
        'Flags.lastSync',
        'tryCount',
        'Sync',
        'ReadSync',
      ]);
      expect(callableNames(root).filter((name) => excluded.has(name))).toEqual([]);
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
      expect(findingNames(check(root))).toEqual(['OwnFs.writeSync']);
      const names = callableNames(root);
      expect(names).toContain('OwnFs.writeSync');
      expect(names.filter((name) => /^(MirroredFs|Label)\./.test(name))).toEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[TW-11] the repository passes, and the rule has seen its callables (valid)',
    () => {
      expect(check(REPO_ROOT).map(formatFinding)).toEqual([]);
      const names = callableNames(REPO_ROOT);
      expect(names.length).toBeGreaterThanOrEqual(REPOSITORY_FLOOR);
      expect(
        missingFrom(names, ['run', 'retry', 'memo', 'fakeClock', 'wire', 'airlock', 'Scope.spawn']),
      ).toEqual([]);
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
      expect(findingNames(check(root))).toEqual([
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
      ).toEqual([]);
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
      expect(findingNames(check(root))).toEqual(['tryStart', 'Pool.releaseSync']);
      expect(callableNames(root).toSorted()).toEqual(['Pool.releaseSync', 'start', 'tryStart']);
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
      expect(findingNames(findings)).toEqual(['parseURLSync', 'tryReadSync', 'Keys.file.Sync']);
      expect(messageOf(findings, 'parseURLSync')).toContain('tryParseURL');
      expect(messageOf(findings, 'tryReadSync')).toContain('tryRead');
      expect(messageOf(findings, 'tryReadSync')).not.toContain('tryTryRead');
      expect(missingFrom(callableNames(root), ['Sync', 'Keys.Sync'])).toEqual([]);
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
      expect(findingNames(check(root))).toEqual([
        'Files.readSync',
        'Files.tryOpen',
        'shared.flushSync',
        'maybe.flushSync',
      ]);
      expect(callableNames(root).toSorted()).toEqual([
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
      expect(findingNames(check(root))).toEqual([
        'tryStart',
        'Loader.tryLoad',
        'Loader.tryPeek',
        'Loader.tryOpen',
        'Loader.tryMixed',
      ]);
      expect(callableNames(root).toSorted()).toEqual([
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
      expect(findingNames(check(typeOnly))).toEqual([]);
      expect(callableNames(typeOnly)).toEqual(['Factory.build']);

      const valued = rootWith("export * from './factory.ts';\n");
      expect(findingNames(check(valued))).toEqual(['readSync']);
    },
    CHECK_TIMEOUT_MS,
  );
});
