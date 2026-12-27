import { afterEach, describe, expect, it } from '@rstest/core';
import { removeFixtureRoots } from '@better-effect/tools-test-support/lint-api-root';
import {
  CHECK_TIMEOUT_MS,
  ENTRY,
  findingsOf,
  fixesOf,
  namesOf,
  rootOf,
  byRow,
} from './support/lint-api-casing.ts';

describe('lint:api/casing classes', () => {
  afterEach(() => {
    removeFixtureRoots();
  });

  it(
    '[CA-01] a function that spells an initialism as a word is reported (invalid) [PC-063]',
    () => {
      const findings = findingsOf(
        rootOf('export function toJsonSchema(value: string): string { return value; }'),
      );
      expect(
        findings.map(({ rule, file, line, name }) => ({ rule, file, line, name })),
      ).toStrictEqual([{ rule: 'casing', file: ENTRY, line: 1, name: 'toJsonSchema' }]);
      expect(findings[0]?.message).toBe(
        'breaks platform casing: write toJSONSchema (initialisms in capitals, except at the start of a camelCase name; PC-063)',
      );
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
      expect(fixesOf(findingsOf(root))).toStrictEqual(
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
      expect(findingsOf(root)).toStrictEqual([]);
      expect(namesOf(root)).toHaveLength(17);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CA-04] a camelCase type and snake_case members are reported (invalid)',
    () => {
      const root = rootOf('export interface retryPolicy { max_attempts: number; _tag: string }');
      expect(fixesOf(findingsOf(root))).toStrictEqual(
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
      expect(fixesOf(findingsOf(root))).toStrictEqual(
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
      expect(findingsOf(root)).toStrictEqual([]);
      expect(namesOf(root)).toStrictEqual(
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
      expect(fixesOf(findingsOf(root))).toStrictEqual(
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
    '[CA-1142-1] a destructured const may be UPPER_SNAKE unless it is a function (invalid) [regression]',
    () => {
      const root = rootOf(
        'export const { MAX_SIZE, READ_ALL } = { MAX_SIZE: 3, READ_ALL: () => 1 };',
      );
      expect(fixesOf(findingsOf(root))).toStrictEqual(['READ_ALL -> readAll']);
      expect(namesOf(root)).toStrictEqual(byRow(['MAX_SIZE', 'READ_ALL']));
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CA-1142-2] a destructured let is no constant (invalid) [regression]',
    () => {
      const root = rootOf('export let { LET_SIZE } = { LET_SIZE: 3 };');
      expect(fixesOf(findingsOf(root))).toStrictEqual(['LET_SIZE -> letSize']);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CA-1142-3] a const of a nested object pattern or an array pattern may be UPPER_SNAKE (valid) [regression]',
    () => {
      const root = rootOf(
        'export const { LIMITS: { MAX_DEPTH } } = { LIMITS: { MAX_DEPTH: 3 } };',
        'export const [FIRST_SIZE] = [1];',
      );
      expect(findingsOf(root)).toStrictEqual([]);
      expect(namesOf(root)).toStrictEqual(byRow(['MAX_DEPTH', 'FIRST_SIZE']));
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CA-08] initialisms and their plurals inside member names are reported (invalid) [regression]',
    () => {
      const root = rootOf(
        'export interface Keys { baseUrls: string[]; packageJsonPath: string; httpUrl: string }',
      );
      expect(fixesOf(findingsOf(root))).toStrictEqual(
        byRow([
          'Keys.baseUrls -> baseURLs',
          'Keys.packageJsonPath -> packageJSONPath',
          'Keys.httpUrl -> httpURL',
        ]),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CA-20] a function-valued DEFAULT_* const is a constant, also as a renamed export (valid) [DL-356]',
    () => {
      const root = rootOf(
        'export const DEFAULT_RANDOM = (): number => 1;',
        'export const DEFAULT_RETRY_AFTER = (): number => 2;',
        'const defaultPick = (): number => 3;',
        'export { defaultPick as DEFAULT_PICK };',
        'export const fooBar = (): number => 4;',
      );
      expect(findingsOf(root)).toStrictEqual([]);
      expect(namesOf(root)).toStrictEqual(
        byRow(['DEFAULT_RANDOM', 'DEFAULT_RETRY_AFTER', 'DEFAULT_PICK', 'fooBar']),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CA-21] a function-valued name outside the DEFAULT_* convention is still a function (invalid) [PC-063] [regression]',
    () => {
      const root = rootOf(
        'export let DEFAULT_LET = (): number => 1;',
        'export function DEFAULT_FN(): void {}',
        'export const DEFAULT_ = (): number => 2;',
        'export const DEFAULT_lower = (): number => 3;',
        'export const DEFAULTS_X = (): number => 4;',
        'export const foobar_x = (): number => 5;',
        'export const READ_ALL = (): number => 6;',
        'export const fooBar = (): number => 7;',
      );
      expect(fixesOf(findingsOf(root))).toStrictEqual(
        byRow([
          'DEFAULT_LET -> defaultLet',
          'DEFAULT_FN -> defaultFn',
          'DEFAULT_ -> default',
          'DEFAULT_lower -> defaultLower',
          'DEFAULTS_X -> defaultsX',
          'foobar_x -> foobarX',
          'READ_ALL -> readAll',
        ]),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[CA-23] Id is a word: Id names pass while rawUrl, userUrls and packageJsonPath are reported (valid) [PC-063]',
    () => {
      const root = rootOf(
        'export interface Keys { userId: string; testId: string; userIds: string[]; rawUrl: string; userUrls: string[]; packageJsonPath: string }',
        'export type IdSource = string;',
        'export const cryptoIds = 1;',
        'export function fakeIds(): void {}',
        'export interface FakeIdsOptions {}',
      );
      expect(fixesOf(findingsOf(root))).toStrictEqual(
        byRow([
          'Keys.rawUrl -> rawURL',
          'Keys.userUrls -> userURLs',
          'Keys.packageJsonPath -> packageJSONPath',
        ]),
      );
    },
    CHECK_TIMEOUT_MS,
  );
});
