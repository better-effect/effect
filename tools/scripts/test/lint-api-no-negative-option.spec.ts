import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { API_RULES, formatFinding } from '../lint-api.ts';
import type { ApiFinding, PublicApi } from '../lint-api.ts';
import { noNegativeOption, optionMembers } from '../lint-api/no-negative-option.ts';
import { createFixtureRoot, removeFixtureRoots } from './support/lint-api-root.ts';
import { SOURCES } from './support/lint-api-sources.ts';
import { apiOk, reportOk } from './support/lint-api-entries.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const CHECK_TIMEOUT_MS = 60_000;
const DEMO_FILE = 'packages/demo/src/index.ts';
const MIRRORS = '/** @mirrors keyv */';
const MESSAGE =
  "is a negated option name: name the option for what it turns on, or use a string union such as 'on' | 'off' for a two-way setting (PC-024)";

type Brief = readonly [name: string, line: number, exportName: string];

const demoRoot = (...rows: readonly string[]): string =>
  createFixtureRoot({ demo: `${rows.join('\n')}\n` });

const findingsOf = (root: string): readonly ApiFinding[] =>
  reportOk(root, [noNegativeOption], SOURCES).findings;

const apiOf = (root: string): PublicApi => apiOk(root, SOURCES);

const ordered = (rows: readonly Brief[]): readonly Brief[] =>
  rows.toSorted((left, right) => left.join(' ').localeCompare(right.join(' '), 'en'));

const brief = (findings: readonly ApiFinding[]): readonly Brief[] =>
  ordered(findings.map(({ name, line, exportName }) => [name, line, exportName]));

describe('lint-api/no-negative-option', () => {
  afterEach(removeFixtureRoots);

  it(
    '[NN-01] a negated option name is reported with its location and the way to fix it (invalid)',
    () => {
      const findings = findingsOf(
        demoRoot(
          'export interface FetchOptions {',
          '  noCache?: boolean;',
          '  disableRetry?: boolean;',
          '  unordered?: boolean;',
          '  unsafe?: boolean;',
          '  unreadable?: boolean;',
          '}',
        ),
      );
      expect(brief(findings)).toEqual(
        ordered([
          ['FetchOptions.noCache', 2, 'FetchOptions'],
          ['FetchOptions.disableRetry', 3, 'FetchOptions'],
          ['FetchOptions.unordered', 4, 'FetchOptions'],
          ['FetchOptions.unsafe', 5, 'FetchOptions'],
          ['FetchOptions.unreadable', 6, 'FetchOptions'],
        ]),
      );
      const first = findings.filter((finding) => finding.name === 'FetchOptions.noCache');
      expect(first).toEqual([
        {
          rule: 'no-negative-option',
          packageName: '@better-effect/demo',
          subpath: '.',
          exportName: 'FetchOptions',
          file: DEMO_FILE,
          line: 2,
          name: 'FetchOptions.noCache',
          message: MESSAGE,
        },
      ]);
      expect(first.map(formatFinding).join('\n')).toContain(
        `${DEMO_FILE}:2: lint:api/no-negative-option FetchOptions.noCache:`,
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NN-02] plain words that start with un or no, and quoted keys, are not reported (valid)',
    () => {
      const root = demoRoot(
        "export interface PlainOptions { unit?: string; until?: Date; unique?: boolean; unwrap?: boolean; universal?: boolean; unknownKeys?: 'strip' | 'keep'; notify?: boolean; nodeId?: string; nothing?: number; 'no-cache'?: boolean; 'unordered-keys'?: boolean }",
      );
      expect(findingsOf(root)).toEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NN-03] only options are checked, and a finding belongs to the binding that takes them',
    () => {
      const root = demoRoot(
        'export interface Result { unchanged: boolean; noMatch: boolean }',
        'export interface Series { unit: string }',
        'export function load(path: string, options?: { noCache?: boolean }): void {}',
        'export interface LoadConfig { disableRetry?: boolean }',
        'export function load2(path: string, options: LoadConfig): void {}',
        'export declare class Pool { constructor(options: { unbounded?: boolean }); send(body: string, options?: { noWait?: boolean }): void }',
      );
      expect(brief(findingsOf(root))).toEqual(
        ordered([
          ['load.options.noCache', 3, 'load'],
          ['LoadConfig.disableRetry', 4, 'load2'],
          ['Pool.constructor.options.unbounded', 6, 'Pool'],
          ['Pool.send.options.noWait', 6, 'Pool'],
        ]),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NN-04] named and anonymous nested types are walked, and a recursive type is walked once (exceptional)',
    () => {
      const root = demoRoot(
        'interface Tls { unverified?: boolean }',
        'export interface ServerOptions { tls?: Tls; inline?: { noDelay?: boolean } }',
        'interface Link { unlinked?: boolean; next?: Link }',
        'export interface ListOptions { head?: Link }',
      );
      expect(brief(findingsOf(root))).toEqual(
        ordered([
          ['ServerOptions.tls.unverified', 1, 'ServerOptions'],
          ['ServerOptions.inline.noDelay', 2, 'ServerOptions'],
          ['ListOptions.head.unlinked', 3, 'ListOptions'],
        ]),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NN-05] a shared options type keeps a finding for each public binding, and a mirrored binding is exempt',
    () => {
      const root = demoRoot(
        'interface SetOptions { noExpire?: boolean }',
        MIRRORS,
        'export interface Kv { set(key: string, options?: SetOptions): void }',
        'export interface Mine { set(key: string, options?: SetOptions): void; get(key: string, options?: SetOptions): void }',
      );
      expect(brief(noNegativeOption.check(apiOf(root)))).toEqual(
        ordered([
          ['SetOptions.noExpire', 1, 'Kv'],
          ['SetOptions.noExpire', 1, 'Mine'],
        ]),
      );
      expect(brief(findingsOf(root))).toEqual([['SetOptions.noExpire', 1, 'Mine']]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NN-06] the public options of the repository hold no negated name, and the walk is not empty (valid)',
    () => {
      expect(findingsOf(REPO_ROOT).map(formatFinding)).toEqual([]);
      const members = optionMembers(apiOf(REPO_ROOT));
      // DL-488: group the option names by the package folder of the declaring file. A package
      // with no option name is skipped, and at least one package must yield a name.
      const byPackage = Map.groupBy(members, ({ file }) => file.split('/')[1] ?? '');
      const populated = [...byPackage.values()].filter((group) => group.length > 0);
      expect(populated.length).toBeGreaterThanOrEqual(1);
      const names = new Set(members.map((member) => member.name));
      expect([...names]).toEqual(
        expect.arrayContaining([
          'MemoOptions.capacity',
          'SleepOptions.signal',
          'TimeoutOptions.orElse',
        ]),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it('[NN-07] the runner registers the rule under its id (valid)', () => {
    expect(API_RULES).toContain(noNegativeOption);
    expect(noNegativeOption.id).toBe('no-negative-option');
  });

  it(
    '[NN-08] an exported options root still counts for each binding that exposes it (exceptional)',
    () => {
      const shared = demoRoot(
        MIRRORS,
        'export interface SetOptions { noExpire?: boolean }',
        'export function mine(options: SetOptions): void {}',
      );
      expect(brief(noNegativeOption.check(apiOf(shared)))).toEqual(
        ordered([
          ['SetOptions.noExpire', 2, 'SetOptions'],
          ['SetOptions.noExpire', 2, 'mine'],
        ]),
      );
      expect(brief(findingsOf(shared))).toEqual([['SetOptions.noExpire', 2, 'mine']]);
      const nested = demoRoot(
        'export interface TlsOptions { unverified?: boolean }',
        'export interface ServerOptions { tls?: TlsOptions }',
      );
      expect(brief(findingsOf(nested))).toEqual(
        ordered([
          ['TlsOptions.unverified', 1, 'TlsOptions'],
          ['ServerOptions.tls.unverified', 1, 'ServerOptions'],
        ]),
      );
    },
    CHECK_TIMEOUT_MS,
  );
});
