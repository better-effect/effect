import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { API_RULES } from '../lint-api-model.ts';
import { formatFinding } from '../lint-api.ts';
import type { ApiFinding } from '../lint-api.ts';
import { booleanIsPrefix, booleanProperties } from '../lint-api/boolean-is-prefix.ts';
import { createFixtureRoot, removeFixtureRoots } from './support/lint-api-root.ts';
import { SOURCES } from './support/lint-api-sources.ts';
import { apiOk, reportOk } from './support/lint-api-entries.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const CHECK_TIMEOUT_MS = 60_000;
const INDEX_FILE = 'packages/demo/src/index.ts';
const TWO_ENTRIES = Object.freeze({ '.': './src/index.ts', './extra': './src/extra.ts' });

const lines = (...rows: readonly string[]): string => `${rows.join('\n')}\n`;

const demoRoot = (...rows: readonly string[]): string =>
  createFixtureRoot({ demo: lines(...rows) });

const check = (root: string): readonly ApiFinding[] =>
  reportOk(root, [booleanIsPrefix], SOURCES).findings;

const places = (findings: readonly ApiFinding[]): readonly (readonly [string, number])[] =>
  findings.map(({ name, line }) => [name, line]);

const bindingsOf = (findings: readonly ApiFinding[]): readonly string[] =>
  findings
    .map(({ name, line, subpath }) => `${name} ${String(line)} ${subpath}`)
    .toSorted((left, right) => left.localeCompare(right));

describe('lint:api/boolean-is-prefix', () => {
  afterEach(removeFixtureRoots);

  it.each([
    ['isOpen', 'open'],
    ['isTTY', 'tty'],
    ['isURLSafe', 'urlSafe'],
  ])(
    '[BI-01] the boolean property %s is a finding that says to write %s (invalid)',
    (name, fix) => {
      const findings = check(demoRoot(`export interface Gate { readonly ${name}: boolean }`));
      const [message] = findings.map((finding) => finding.message);
      expect(findings).toStrictEqual([
        {
          rule: 'boolean-is-prefix',
          packageName: '@better-effect/demo',
          subpath: '.',
          exportName: 'Gate',
          file: INDEX_FILE,
          line: 1,
          name: `Gate.${name}`,
          message,
        },
      ]);
      const prefix = `${INDEX_FILE}:1: lint:api/boolean-is-prefix Gate.${name}:`;
      expect(findings.map((finding) => formatFinding(finding).startsWith(prefix))).toStrictEqual([
        true,
      ]);
      expect(message).toContain(`write ${fix} instead`);
      expect(message).toContain('PC-062');
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BI-02] optional, nested, literal, accessor, static, constant and union properties are findings (invalid)',
    () => {
      const findings = check(
        demoRoot(
          'export interface Options {',
          '  isEnabled?: boolean;',
          '  retry?: { isLimited?: boolean | undefined };',
          '  readonly isFixed: true;',
          '}',
          'export declare class Pool {',
          '  get isReady(): boolean;',
          '  static isShared: boolean;',
          '}',
          'export const flags = { isOn: true };',
          'export type Reply = { isOk: boolean } | { error: string };',
        ),
      );
      expect(places(findings)).toStrictEqual([
        ['Options.isEnabled', 2],
        ['Options.retry.isLimited', 3],
        ['Options.isFixed', 4],
        ['Pool.isReady', 7],
        ['Pool.isShared', 8],
        ['flags.isOn', 10],
        ['Reply.isOk', 11],
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BI-03] methods, functions, other types and hidden members keep the prefix (valid)',
    () => {
      const findings = check(
        demoRoot(
          'export interface Git { isClean(): boolean; isValid: (value: string) => boolean; issue: boolean; isolated: boolean; isMixed: boolean | string; isCount: number; isMaybe: boolean | null }',
          'export function isRedacted(value: unknown): boolean { return value === 1; }',
          'export declare class Vault { private isSecret: boolean; protected isGuarded: boolean; #isHidden: boolean }',
          'export const isReady = true;',
        ),
      );
      expect(findings).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BI-04] a property that a host package declares is not a finding, passed on or extended (exceptional)',
    () => {
      const root = createFixtureRoot({
        demo: {
          files: {
            'node_modules/fake-host/package.json': '{"name":"fake-host","types":"./index.d.ts"}',
            'node_modules/fake-host/index.d.ts': 'export interface Host { isTTY: boolean }\n',
            'src/index.ts': lines(
              "import type { Host } from 'fake-host';",
              "export type { Host } from 'fake-host';",
              'export interface Own extends Host { ok: boolean }',
            ),
          },
        },
      });
      expect(check(root)).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BI-05] each public binding of a property has its own finding (valid and invalid)',
    () => {
      const root = createFixtureRoot({
        demo: {
          exports: TWO_ENTRIES,
          files: {
            'src/index.ts': lines(
              'interface Base { isOpen: boolean }',
              'export interface First extends Base {}',
              'export interface Second extends Base {}',
              'export interface Gate { isShut: boolean }',
            ),
            'src/extra.ts': lines("export type { Gate } from './index.ts';"),
          },
        },
      });
      expect(bindingsOf(check(root))).toStrictEqual([
        'First.isOpen 1 .',
        'Gate.isShut 4 .',
        'Gate.isShut 4 ./extra',
        'Second.isOpen 1 .',
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BI-06] recursive types end and an exported type is reported under its own name only (exceptional)',
    () => {
      const findings = check(
        demoRoot(
          'export type Tree = { isLeaf: boolean; next?: Tree; child?: Node };',
          'export interface Node { isLast: boolean; parent?: Node }',
        ),
      );
      expect(places(findings)).toStrictEqual([
        ['Tree.isLeaf', 1],
        ['Node.isLast', 2],
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[BI-07] the repository has no finding and the walk reads its boolean properties (valid)',
    () => {
      const { findings } = reportOk(REPO_ROOT, [booleanIsPrefix], SOURCES);
      expect(findings.map(formatFinding)).toStrictEqual([]);
      const properties = booleanProperties(apiOk(REPO_ROOT, SOURCES));
      // DL-488: a package with no boolean property is skipped, not counted against a floor.
      const byPackage = Map.groupBy(properties, ({ packageName }) => packageName);
      const populated = [...byPackage.values()].filter((group) => group.length > 0);
      expect(populated.length).toBeGreaterThanOrEqual(1);
      expect(properties.map(({ name }) => name)).toStrictEqual(
        expect.arrayContaining(['WireOptions.eager']),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it('[BI-08] the rule is registered under its id (valid)', () => {
    expect(API_RULES).toContain(booleanIsPrefix);
    expect(booleanIsPrefix.id).toBe('boolean-is-prefix');
  });

  it(
    '[BI-09] a type with no export is walked and a mirrored export hides no other one (exceptional)',
    () => {
      const nested = check(
        demoRoot(
          'interface Local { isOpen: boolean }',
          'export interface Options { nested: Local }',
        ),
      );
      expect(places(nested)).toStrictEqual([['Options.nested.isOpen', 1]]);

      const root = createFixtureRoot({
        demo: {
          exports: TWO_ENTRIES,
          files: {
            'src/base.ts': lines('export interface Base { isEnabled: boolean }'),
            'src/index.ts': lines(
              "import type { Base } from './base.ts';",
              '/** @mirrors keyv */',
              'export interface Flags extends Base {}',
            ),
            'src/extra.ts': lines(
              "import type { Base } from './base.ts';",
              'export interface Flags extends Base {}',
            ),
          },
        },
      });
      expect(bindingsOf(check(root))).toStrictEqual(['Flags.isEnabled 1 ./extra']);
    },
    CHECK_TIMEOUT_MS,
  );
});
