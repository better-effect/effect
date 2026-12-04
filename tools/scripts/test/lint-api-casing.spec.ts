import path from 'node:path';
import { afterEach, describe, expect, it, rs } from '@rstest/core';
import {
  API_RULES,
  checkRepository,
  formatFinding,
  publicEntries,
  readPublicApi,
} from '../lint-api.ts';
import type { ApiFinding, PublicApi } from '../lint-api.ts';
import { casing, checkCasing } from '../lint-api/casing.ts';
import { publicNames } from '../lint-api-casing-names.ts';
import { createFixtureRoot, removeFixtureRoots } from './support/lint-api-root.ts';

const CHECK_TIMEOUT_MS = 60_000;
const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const ENTRY = 'packages/demo/src/index.ts';
const BASE = 'packages/demo/src/base.ts';
const LIST = 'tools/scripts/lint-api-casing-allow.json';
const SAMPLE_SOURCE = 'export type AiFailure = string;\n';
const SAMPLE_WARNING =
  'lint:api/casing warning: packages/demo/src/index.ts AiFailure is excepted until 9999-12-31: fixture reason';
const TWO_ENTRIES: Readonly<Record<string, string>> = {
  '.': './src/index.ts',
  './extra': './src/extra.ts',
};

interface SampleEntry {
  readonly file: string;
  readonly name: string;
  readonly reason: string;
  readonly expires: string;
}

const sample = (expires: string): SampleEntry => ({
  file: ENTRY,
  name: 'AiFailure',
  reason: 'fixture reason',
  expires,
});

const lines = (...rows: readonly string[]): string => `${rows.join('\n')}\n`;

const rootOf = (...rows: readonly string[]): string => createFixtureRoot({ demo: lines(...rows) });

const rootWithList = (list: string): string =>
  createFixtureRoot({
    demo: { files: { 'src/index.ts': SAMPLE_SOURCE, [`../../${LIST}`]: list } },
  });

const rootWithEntries = (...entries: readonly unknown[]): string =>
  rootWithList(JSON.stringify(entries));

const apiOf = (root: string): PublicApi => readPublicApi(root, publicEntries(root));

const findingsOf = (root: string): readonly ApiFinding[] =>
  checkRepository(root, [casing]).findings;

const namesOf = (root: string): readonly string[] =>
  publicNames(apiOf(root))
    .map((found) => found.name)
    .toSorted();

const fixOf = (finding: ApiFinding): string => /write (\S+)/.exec(finding.message)?.[1] ?? '';

const byRow = (rows: readonly string[]): readonly string[] => rows.toSorted();

function fixesOf(findings: readonly ApiFinding[]): readonly string[] {
  expect(findings.filter((finding) => finding.rule !== 'casing')).toEqual([]);
  return byRow(findings.map((finding) => `${finding.name} -> ${fixOf(finding)}`));
}

const placesOf = (
  findings: readonly ApiFinding[],
): readonly (readonly [string, number, string])[] =>
  findings.map((finding) => [finding.file, finding.line, finding.name]);

function messageThrownBy(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return 'nothing was thrown';
}

const silenceWarnings = () => rs.spyOn(console, 'warn').mockImplementation(() => undefined);

describe('lint:api/casing', () => {
  afterEach(() => {
    rs.restoreAllMocks();
    removeFixtureRoots();
  });

  it(
    '[CA-01] a function that spells an initialism as a word is reported (invalid) [PC-063]',
    () => {
      const findings = findingsOf(
        rootOf('export function toJsonSchema(value: string): string { return value; }'),
      );
      expect(findings.map(({ rule, file, line, name }) => ({ rule, file, line, name }))).toEqual([
        { rule: 'casing', file: ENTRY, line: 1, name: 'toJsonSchema' },
      ]);
      expect(findings[0]?.message).toContain('write toJSONSchema');
      expect(findings[0]?.message).toContain('PC-063');
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CA-02] types that spell an initialism as a word are reported (invalid)',
    () => {
      const root = rootOf(
        'export type AiFailure = string;',
        'export interface RpcUnavailable { readonly at: number }',
        'export declare class McpFailure {}',
      );
      expect(fixesOf(findingsOf(root))).toEqual(
        byRow([
          'AiFailure -> AIFailure',
          'RpcUnavailable -> RPCUnavailable',
          'McpFailure -> MCPFailure',
        ]),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CA-03] names cased as on the platform pass, initialisms, plurals and look-alikes among them (valid)',
    () => {
      const root = rootOf(
        'export const jsonSource = 1;',
        'export const mcpTool = 2;',
        'export function toJSONSchema(): void {}',
        'export type AIFailure = string;',
        'export const DEFAULT_RELEASE_DEADLINE_MS = 5;',
        'export interface Keys { id: string; ids: string[]; idleTtl: number; identity: string; userIDs: string[]; baseURLs: string[]; base64URL: string; sha256ID: string; jsonURL: string; isHttps: boolean; utf8x: string }',
      );
      expect(findingsOf(root)).toEqual([]);
      expect(namesOf(root)).toHaveLength(17);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CA-04] a camelCase type and snake_case members are reported (invalid)',
    () => {
      const root = rootOf('export interface retryPolicy { max_attempts: number; _tag: string }');
      expect(fixesOf(findingsOf(root))).toEqual(
        byRow([
          'retryPolicy -> RetryPolicy',
          'retryPolicy.max_attempts -> maxAttempts',
          'retryPolicy._tag -> tag',
        ]),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CA-05] UPPER_SNAKE is for a constant that is no function, PascalCase for types and constructors (invalid)',
    () => {
      const root = rootOf(
        'export function ParseThing(): void {}',
        'export let MAX_SIZE = 1;',
        'export const max_size = 2;',
        'export const Defaults = { size: 1 };',
        'export const READ_ALL = (): number => 1;',
      );
      expect(fixesOf(findingsOf(root))).toEqual(
        byRow([
          'ParseThing -> parseThing',
          'MAX_SIZE -> maxSize',
          'max_size -> maxSize',
          'Defaults -> defaults',
          'READ_ALL -> readAll',
        ]),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CA-06] constant members and constructors keep their platform casing (valid)',
    () => {
      const root = rootOf(
        'export const ExitCode = { OK: 0, TYPE_ERRORS: 3 } as const;',
        'export type ExitCode = (typeof ExitCode)[keyof typeof ExitCode];',
        'export declare class Limits { static readonly MAX_SIZE: number }',
        'export declare const Pool: new () => object;',
        'export interface Host { Pool: new () => object }',
        'export declare const codes: { readonly NOT_FOUND: 4 };',
      );
      expect(findingsOf(root)).toEqual([]);
      expect(namesOf(root)).toEqual(
        byRow([
          'ExitCode',
          'ExitCode.OK',
          'ExitCode.TYPE_ERRORS',
          'Limits',
          'Limits.MAX_SIZE',
          'Pool',
          'Host',
          'Host.Pool',
          'codes',
          'codes.NOT_FOUND',
        ]),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CA-07] functions and instance data are no constants, readonly or not (invalid)',
    () => {
      const root = rootOf(
        'export interface Box { MAX: number; readonly RUN: () => void; Label: string; readonly BASE_URL: string }',
        'export declare class Vault { readonly MAX_SIZE: number }',
      );
      expect(fixesOf(findingsOf(root))).toEqual(
        byRow([
          'Box.MAX -> max',
          'Box.RUN -> run',
          'Box.Label -> label',
          'Box.BASE_URL -> baseURL',
          'Vault.MAX_SIZE -> maxSize',
        ]),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CA-08] initialisms and their plurals inside member names are reported (invalid)',
    () => {
      const root = rootOf(
        'export interface Keys { userIds: string[]; baseUrls: string[]; testId: string; packageJsonPath: string; httpUrl: string; Id: string }',
      );
      expect(fixesOf(findingsOf(root))).toEqual(
        byRow([
          'Keys.userIds -> userIDs',
          'Keys.baseUrls -> baseURLs',
          'Keys.testId -> testID',
          'Keys.packageJsonPath -> packageJSONPath',
          'Keys.httpUrl -> httpURL',
          'Keys.Id -> id',
        ]),
      );
    },
    CHECK_TIMEOUT_MS,
  );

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
      expect(findingsOf(root)).toEqual([]);
      expect(namesOf(root)).toEqual(
        byRow(['Own', 'Own.ok', 'Keys', 'Keys.$schema', 'Vault', 'table']),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CA-10] union parts, static members, object members and two declarations on one line are judged (invalid)',
    () => {
      const findings = findingsOf(
        rootOf(
          'export type Reply = { ok_value: 1 } | { error_value: 2 };',
          'export declare class Vault { static make_one(): void }',
          'export const files = { read_all: (): number => 1 };',
          'export type Pair = { raw_id: 1 } | { raw_id: 2 };',
        ),
      );
      expect(fixesOf(findings)).toEqual(
        byRow([
          'Reply.ok_value -> okValue',
          'Reply.error_value -> errorValue',
          'Vault.make_one -> makeOne',
          'files.read_all -> readAll',
          'Pair.raw_id -> rawID',
          'Pair.raw_id -> rawID',
        ]),
      );
      expect(
        findings.filter((finding) => finding.name === 'Pair.raw_id').map((finding) => finding.line),
      ).toEqual([4, 4]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CA-11] a declaration is reported once, after its declaring type, and a renamed export by its public name (invalid)',
    () => {
      const root = createFixtureRoot({
        demo: {
          exports: TWO_ENTRIES,
          files: {
            'src/base.ts': lines(
              'interface Base { testId: string }',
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
      expect(placesOf(findingsOf(root))).toEqual([
        [BASE, 1, 'Base.testId'],
        [BASE, 4, 'to_json'],
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CA-12] an exception that has not expired warns on every run (valid) [DL-152]',
    () => {
      const root = rootWithEntries(sample('9999-12-31'));
      const warn = silenceWarnings();
      expect(findingsOf(root)).toEqual([]);
      expect(findingsOf(root)).toEqual([]);
      expect(warn.mock.calls).toEqual([[SAMPLE_WARNING], [SAMPLE_WARNING]]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CA-13] an exception ends after its day, and a leap day is a day (invalid)',
    () => {
      const warn = silenceWarnings();
      const api = apiOf(rootWithEntries(sample('2030-05-05')));
      expect(checkCasing(api, '2030-05-05')).toEqual([]);
      expect(warn).toHaveBeenCalledTimes(1);
      const late = checkCasing(api, '2030-05-06');
      expect(late.map((finding) => finding.name)).toEqual(['AiFailure']);
      expect(late[0]?.message).toContain('expired on 2030-05-05');
      const past = findingsOf(rootWithEntries(sample('2000-01-01')));
      expect(past.map((finding) => finding.name)).toEqual(['AiFailure']);
      expect(checkCasing(apiOf(rootWithEntries(sample('2028-02-29'))), '2028-02-29')).toEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CA-14] an entry that tolerates nothing is reported (invalid)',
    () => {
      silenceWarnings();
      const entry = sample('9999-12-31');
      const findings = findingsOf(
        rootWithEntries(
          entry,
          { ...entry, name: 'Gone' },
          { ...entry, file: 'packages/demo/src/other.ts' },
        ),
      );
      expect(placesOf(findings)).toEqual([
        [LIST, 1, 'Gone'],
        [LIST, 1, 'AiFailure'],
      ]);
      expect(findings[0]?.message).toContain('remove it');
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CA-15] a list that cannot be read is an error that names the list and the entry (exceptional)',
    () => {
      silenceWarnings();
      const entry = sample('9999-12-31');
      const lists: readonly (readonly [string, string])[] = [
        ['{ not json', ''],
        ['{}', ''],
        [JSON.stringify([{ ...entry, reason: ' ' }]), 'entry 0'],
        [JSON.stringify([sample('31/12/2026')]), 'entry 0'],
        [JSON.stringify([sample('2030-02-31')]), 'entry 0'],
        [JSON.stringify([sample('2030-13-01')]), 'entry 0'],
        [JSON.stringify([null]), 'entry 0'],
        [JSON.stringify([entry, sample('2030-01-01')]), 'entry 1'],
      ];
      for (const [list, index] of lists) {
        const root = rootWithList(list);
        const message = messageThrownBy(() => findingsOf(root));
        expect(message, list).toContain(LIST);
        expect(message, list).toContain(index);
      }
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CA-16] the repository passes with its exception list, and not on an empty input (valid)',
    () => {
      silenceWarnings();
      expect(checkRepository(REPO_ROOT, [casing]).findings.map(formatFinding)).toEqual([]);
      const names = namesOf(REPO_ROOT);
      expect(names.length).toBeGreaterThanOrEqual(500);
      expect(names).toEqual(
        expect.arrayContaining(['run', 'retry', 'wire', 'fakeClock', 'ExitCode.OK']),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it('[CA-17] the rule is registered with the API check (valid)', () => {
    expect(API_RULES).toContain(casing);
    expect(casing.id).toBe('casing');
  });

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
        expect(placesOf(findings), extra).toEqual(
          Array.from({ length: count }, () => [BASE, 1, 'to_json']),
        );
        expect(new Set(findings.map(fixOf)), extra).toEqual(new Set(['toJSON']));
      }
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CA-19] a merged property carries every name that was written (invalid)',
    () => {
      const findings = findingsOf(
        rootOf(
          'export type Combined = { raw_id: 1 } & { raw_id: 1 };',
          'export declare class Cache { get max_size(): number; set max_size(value: number) }',
        ),
      );
      expect(
        byRow(findings.map((found) => `${String(found.line)} ${found.name} -> ${fixOf(found)}`)),
      ).toEqual([
        '1 Combined.raw_id -> rawID',
        '1 Combined.raw_id -> rawID',
        '2 Cache.max_size -> maxSize',
        '2 Cache.max_size -> maxSize',
      ]);
    },
    CHECK_TIMEOUT_MS,
  );
});
