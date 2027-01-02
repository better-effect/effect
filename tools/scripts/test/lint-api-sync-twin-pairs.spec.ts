import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import type { ApiFinding } from '../lint-api-types.ts';
import { publicCallables, syncTwinNaming } from '../lint-api/sync-twin-naming.ts';
import { VOCABULARY_FILE } from '../vocabulary-model.ts';
import { parseVocabulary } from '../vocabulary-parse.ts';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '@better-effect/tools-test-support/lint-api-root';
import { SOURCES } from './support/lint-api-sources.ts';
import { apiOk, reportOk } from './support/lint-api-entries.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const CHECK_TIMEOUT_MS = 60_000;
const DEMO_PACKAGE = '@better-effect/demo';
const TWIN_ROW_NAME = 'xSync, only as the twin of an exported x';
const LONE_MESSAGE =
  'ends in "Sync": a twin that returns at once is named with the try prefix (tryFoo), and there is no blocking twin (PC-031)';

const containing = (names: readonly string[]): unknown => expect.arrayContaining([...names]);

const lines = (...rows: readonly string[]): string => `${rows.join('\n')}\n`;

const demoRoot = (...rows: readonly string[]): string =>
  createFixtureRoot({ demo: lines(...rows) });

const check = (root: string): readonly ApiFinding[] =>
  reportOk(root, [syncTwinNaming], SOURCES).findings;

const callableNames = (root: string): readonly string[] =>
  publicCallables(apiOk(root, SOURCES)).map(({ name }) => name);

const names = (findings: readonly ApiFinding[]): readonly string[] =>
  findings.map(({ name }) => name);

function sites(findings: readonly ApiFinding[]): readonly {
  readonly name: string;
  readonly packageName: string;
  readonly subpath: string;
}[] {
  return findings.map(({ name, packageName, subpath }) => ({ name, packageName, subpath }));
}

const SETTLE_SOURCE = lines(
  'export function settle(run: () => number): Promise<number> { return Promise.resolve(run()); }',
);

const TWIN_SOURCE = lines(
  'export function settle(run: () => number): Promise<number> { return Promise.resolve(run()); }',
  'export function settleSync(run: () => number): number { return run(); }',
);

describe('lint:api/sync-twin-naming twin pairs (DL-381)', () => {
  afterEach(removeFixtureRoots);

  it(
    '[TW-19] a Sync twin passes when the same entry exports a callable under the base name (valid)',
    () => {
      const root = demoRoot(
        'export function settleSync(run: () => number): number { return run(); }',
        'export function settle(run: () => number): Promise<number> { return Promise.resolve(run()); }',
        'export const airlock = (): Promise<void> => Promise.resolve();',
        'export const airlockSync = (): void => {};',
      );
      expect(check(root)).toStrictEqual([]);
      expect(callableNames(root)).toStrictEqual(
        containing(['settle', 'settleSync', 'airlock', 'airlockSync']),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[TW-20] [regression] a lone Sync name stays a finding with the same message (invalid)',
    () => {
      const findings = check(demoRoot('export function fooSync(): void {}'));
      expect(names(findings)).toStrictEqual(['fooSync']);
      expect(findings.map(({ message }) => message)).toStrictEqual([LONE_MESSAGE]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[TW-21] [regression] a base name in another entry of the package does not count (invalid)',
    () => {
      const root = createFixtureRoot({
        demo: {
          files: {
            'src/index.ts': SETTLE_SOURCE,
            'src/sync.ts': lines('export function settleSync(): void {}'),
          },
          exports: { '.': './src/index.ts', './sync': './src/sync.ts' },
        },
      });
      expect(sites(check(root))).toStrictEqual([
        { name: 'settleSync', packageName: DEMO_PACKAGE, subpath: './sync' },
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[TW-22] every entry that exports a twin must export the base, and the finding names the entry without it (invalid)',
    () => {
      const root = createFixtureRoot({
        demo: {
          files: {
            'src/twin.ts': TWIN_SOURCE,
            'src/index.ts': lines("export { settle, settleSync } from './twin.ts';"),
            'src/extra.ts': lines("export { settleSync } from './twin.ts';"),
          },
          exports: { '.': './src/index.ts', './extra': './src/extra.ts' },
        },
      });
      expect(sites(check(root))).toStrictEqual([
        { name: 'settleSync', packageName: DEMO_PACKAGE, subpath: './extra' },
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[TW-23] [regression] a base name in another package does not count (invalid)',
    () => {
      const root = createFixtureRoot({
        demo: SETTLE_SOURCE,
        other: lines('export function settleSync(): void {}'),
      });
      expect(sites(check(root))).toStrictEqual([
        { name: 'settleSync', packageName: '@better-effect/other', subpath: '.' },
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[TW-24] [regression] a base that is not a callable value does not count (invalid)',
    () => {
      const root = createFixtureRoot({
        demo: {
          files: {
            'src/factory.ts': lines(
              'export function open(): Promise<void> { return Promise.resolve(); }',
            ),
            'src/index.ts': lines(
              'export const load = 3;',
              'export function loadSync(): void {}',
              "export type { open } from './factory.ts';",
              'export function openSync(): void {}',
              'export type stat = () => void;',
              'export function statSync(): void {}',
              'export declare class Fetch {}',
              'export function FetchSync(): void {}',
            ),
          },
        },
      });
      expect(names(check(root))).toStrictEqual(['loadSync', 'openSync', 'statSync', 'FetchSync']);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[TW-25] [regression] the base name must match the stem exactly (invalid)',
    () => {
      const findings = check(
        demoRoot(
          'export function Settle(): void {}',
          'export function settleSync(): void {}',
          'export function parse(): void {}',
          'export function parseURLSync(): void {}',
          'export function rea(): void {}',
          'export function readSync(): void {}',
        ),
      );
      expect(names(findings)).toStrictEqual(['settleSync', 'parseURLSync', 'readSync']);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[TW-26] [regression] a member twin stays a finding (invalid)',
    () => {
      const findings = check(
        demoRoot(
          'export interface Files { read(): Promise<string>; readSync(): string }',
          'export const Disk = { write: async (): Promise<void> => {}, writeSync: (): void => {} };',
          'export function close(): Promise<void> { return Promise.resolve(); }',
          'export declare class Pool { static closeSync(): void }',
        ),
      );
      expect(names(findings)).toStrictEqual(['Files.readSync', 'Disk.writeSync', 'Pool.closeSync']);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[TW-27] [regression] a Sync twin that returns a promise stays a finding (invalid)',
    () => {
      const findings = check(
        demoRoot(
          'export function flush(): Promise<void> { return Promise.resolve(); }',
          'export function flushSync(): Promise<void> { return Promise.resolve(); }',
        ),
      );
      expect(names(findings)).toStrictEqual(['flushSync']);
      expect(findings.map(({ message }) => message).join('')).toContain('tryFlush');
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[TW-28] the public export names decide, not the declared names (valid and invalid)',
    () => {
      const root = createFixtureRoot({
        demo: {
          files: {
            'src/twin.ts': TWIN_SOURCE,
            'src/index.ts': lines(
              "export { settle as finish, settleSync as finishSync, settleSync } from './twin.ts';",
            ),
          },
        },
      });
      expect(names(check(root))).toStrictEqual(['settleSync']);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[TW-29] a base that may be undefined or is overloaded still counts (exceptional)',
    () => {
      const findings = check(
        demoRoot(
          'export declare const flush: (() => Promise<void>) | undefined;',
          'export declare function flushSync(): void;',
          'export declare function load(path: string): string;',
          'export declare function load(path: string, encoding: string): string;',
          'export declare function loadSync(path: string): string;',
        ),
      );
      expect(findings).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[TW-30] the vocabulary list carries the DL-381 row (valid)',
    () => {
      const vocabulary = parseVocabulary(
        readFileSync(path.join(REPO_ROOT, VOCABULARY_FILE), 'utf8'),
      );
      const rows = vocabulary.entries.filter(({ decision }) => decision.includes('DL-381'));
      expect(rows.map(({ name }) => name)).toStrictEqual([TWIN_ROW_NAME]);
      expect(Object.keys(vocabulary.decisions)).toContain('DL-381');
    },
    CHECK_TIMEOUT_MS,
  );
});
