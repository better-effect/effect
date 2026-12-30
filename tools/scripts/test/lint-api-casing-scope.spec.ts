import { afterEach, describe, expect, it } from '@rstest/core';
import { publicNames } from '@better-effect/tools-lint-api';
import type { ApiFinding } from '@better-effect/tools-lint-api';
import { TAGGED } from './support/lint-api-mirrors-tag.ts';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '@better-effect/tools-test-support/lint-api-root';
import {
  CHECK_TIMEOUT_MS,
  ENTRY,
  apiOf,
  findingsOf,
  fixOf,
  fixesOf,
  lines,
  namesOf,
  placesOf,
  rootOf,
  byRow,
} from './support/lint-api-casing.ts';

const BASE = 'packages/demo/src/base.ts';
const TWO_ENTRIES: Readonly<Record<string, string>> = {
  '.': './src/index.ts',
  './extra': './src/extra.ts',
};

describe('lint:api/casing scope', () => {
  afterEach(() => {
    removeFixtureRoots();
  });

  it(
    '[CA-09] members of a dependency or of the library, hidden members and data keys are not judged (exceptional)',
    () => {
      const root = createFixtureRoot({
        demo: {
          files: {
            'node_modules/fake-host/package.json': '{"name":"fake-host","types":"./index.d.ts"}',
            'node_modules/fake-host/index.d.ts':
              'export interface HostShape { message_id: string }\n',
            'src/index.ts': lines(
              "import type { HostShape } from 'fake-host';",
              "export type { HostShape } from 'fake-host';",
              'export interface Own extends HostShape { ok: boolean }',
              "export interface Keys { 'no-ambient-clock': boolean; '~standard': number; $schema: string; [Symbol.iterator](): void; 1: string }",
              'export declare class Vault extends Error { private user_id: string; protected base_url: string; #json_id: number }',
              "export declare const table: Readonly<Record<'a_b' | 'c_d', number>>;",
            ),
          },
        },
      });
      expect(findingsOf(root)).toStrictEqual([]);
      expect(namesOf(root)).toStrictEqual(
        byRow(['Own', 'Own.ok', 'Keys', 'Keys.$schema', 'Vault', 'table']),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CA-10] union parts, static members, object members and two declarations on one line are judged (invalid) [regression]',
    () => {
      const findings = findingsOf(
        rootOf(
          'export type Reply = { ok_value: 1 } | { error_value: 2 };',
          'export declare class Vault { static make_one(): void }',
          'export const files = { read_all: (): number => 1 };',
          'export type Pair = { raw_url: 1 } | { raw_url: 2 };',
        ),
      );
      expect(fixesOf(findings)).toStrictEqual(
        byRow([
          'Reply.ok_value -> okValue',
          'Reply.error_value -> errorValue',
          'Vault.make_one -> makeOne',
          'files.read_all -> readAll',
          'Pair.raw_url -> rawURL',
          'Pair.raw_url -> rawURL',
        ]),
      );
      expect(
        findings
          .filter((finding) => finding.name === 'Pair.raw_url')
          .map((finding) => finding.line),
      ).toStrictEqual([4, 4]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CA-11] a declaration is reported once, after its declaring type, and a renamed export by its public name (invalid) [regression]',
    () => {
      const root = createFixtureRoot({
        demo: {
          exports: TWO_ENTRIES,
          files: {
            'src/base.ts': lines(
              'interface Base { rawUrl: string }',
              'export interface First extends Base {}',
              'export interface Second extends Base {}',
              'export function toJSON(): void {}',
            ),
            'src/index.ts': lines(
              "export type { First, Second } from './base.ts';",
              "export { toJSON as to_json } from './base.ts';",
            ),
            'src/extra.ts': lines("export type { First } from './base.ts';"),
          },
        },
      });
      expect(placesOf(findingsOf(root))).toStrictEqual([
        [BASE, 1, 'Base.rawUrl'],
        [BASE, 4, 'to_json'],
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CA-18] every written alias of one declaration is a name of its own (invalid)',
    () => {
      const alias = "export { toJSON as to_json } from './base.ts';";
      const cases: readonly (readonly [string, number])[] = [
        [alias, 2],
        ["export { to_json } from './index.ts';", 1],
        ["export { toJSON } from './base.ts';", 1],
      ];
      for (const [extra, count] of cases) {
        const root = createFixtureRoot({
          demo: {
            exports: TWO_ENTRIES,
            files: {
              'src/base.ts': lines('export function toJSON(): void {}'),
              'src/index.ts': lines(alias),
              'src/extra.ts': lines(extra),
            },
          },
        });
        const findings = findingsOf(root);
        expect(placesOf(findings), extra).toStrictEqual(
          Array.from({ length: count }, () => [BASE, 1, 'to_json']),
        );
        expect(new Set(findings.map(fixOf)), extra).toStrictEqual(new Set(['toJSON']));
      }
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CA-19] a merged property carries every name that was written (invalid) [regression]',
    () => {
      const findings = findingsOf(
        rootOf(
          'export type Combined = { raw_url: 1 } & { raw_url: 1 };',
          'export declare class Cache { get max_size(): number; set max_size(value: number) }',
        ),
      );
      expect(
        byRow(findings.map((found) => `${String(found.line)} ${found.name} -> ${fixOf(found)}`)),
      ).toStrictEqual([
        '1 Combined.raw_url -> rawURL',
        '1 Combined.raw_url -> rawURL',
        '2 Cache.max_size -> maxSize',
        '2 Cache.max_size -> maxSize',
      ]);
    },
    CHECK_TIMEOUT_MS,
  );
});

const UNTAGGED = '';
const SHARED_MEMBER = 'HostShape.baseUrl';
const SPELLING = 'breaks platform casing: write baseURL';

const mixedRoot = (foreignTag: string, ownTag: string): string =>
  rootOf(
    'interface HostShape { readonly baseUrl: string }',
    foreignTag,
    'export type Foreign = HostShape;',
    ownTag,
    'export type Own = HostShape;',
  );

const breachesOf = (
  findings: readonly ApiFinding[],
): readonly (readonly [string, number, string, string, string])[] =>
  findings.map(({ file, line, name, exportName, message }) => [
    file,
    line,
    name,
    exportName,
    message.slice(0, SPELLING.length),
  ]);

describe('lint:api/casing with mirror tags', () => {
  afterEach(() => {
    removeFixtureRoots();
  });

  it(
    '[CM-01] a breach reached through a tagged alias and an ordinary alias is reported once through the ordinary alias (invalid)',
    () => {
      expect(breachesOf(findingsOf(mixedRoot(TAGGED, UNTAGGED)))).toStrictEqual([
        [ENTRY, 1, SHARED_MEMBER, 'Own', SPELLING],
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CM-02] [regression] two ordinary aliases report the breach once through the first (valid)',
    () => {
      expect(breachesOf(findingsOf(mixedRoot(UNTAGGED, UNTAGGED)))).toStrictEqual([
        [ENTRY, 1, SHARED_MEMBER, 'Foreign', SPELLING],
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CM-03] [regression] two tagged aliases keep the declaration exempt (valid)',
    () => {
      expect(findingsOf(mixedRoot(TAGGED, TAGGED))).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CM-04] [regression] publicNames without a preference lists one member with the first binding (valid)',
    () => {
      const members = publicNames(apiOf(mixedRoot(TAGGED, UNTAGGED))).filter(
        (found) => found.name === SHARED_MEMBER,
      );
      expect(members.map((found) => found.exportName)).toStrictEqual(['Foreign']);
    },
    CHECK_TIMEOUT_MS,
  );
});
