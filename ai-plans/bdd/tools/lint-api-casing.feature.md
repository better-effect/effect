@tools @PC-063 @DL-152
Feature: lint:api/casing: public names are cased as on the platform, initialisms in capitals (PC-063)
  As a user of the published packages
  I want public names spelled as the platform spells its own
  So that a name can be written without looking it up.

  This is a repository gate with no upstream behaviour (ST-46), so no scenario has a @B- or @upstream tag.

  Which names are judged. Every export of every published entry, and the members of exported types and values, one
  level deep: instance members of a class, interface or type alias, static members and object members of a value, and
  the properties of every part of a union. Only declarations of our own packages count, never one from a dependency;
  private and protected members, private, symbol, computed, quoted and numeric keys are not judged. A member is named
  after the type, class, variable or function around its declaration. Each name is listed once per written
  declaration; a renamed export is a name of its own for every place that writes the alias, shown at the declaration.

  How they are cased. A class, interface or type alias is PascalCase. Another export is camelCase; a constant that is
  no function may be UPPER_SNAKE (CC-15) and a constructor may be PascalCase. A member is camelCase; a constant member
  (data of a value or a static property, readonly or of a literal type, never of an instance) may be UPPER_SNAKE and a
  constructor member PascalCase. The initialisms AI, HTTP, ID, JSON, MCP, RPC, SDK, SQL and URL are written in
  capitals, except as the first word of a camelCase name, where they are lower.

  Exceptions. The file "tools/scripts/lint-api-casing-allow.json" of the checked root is an array of entries with the
  strings file, name, reason and expires (a real day, YYYY-MM-DD), each pair of file and name once. While its day has
  not passed, an entry turns the finding into a warning; afterwards the finding returns. An entry that tolerates
  nothing is a finding of its own, and a list that cannot be read is an error that names it.

  In the scenarios "an entry" is the file packages/demo/src/index.ts, "findings" are those of the rule over a root,
  "A → B" is one finding of the rule casing named A whose message says "write B", "the exception list" is the file
  above under the fixture root, and "the sample entry" E(expires) is the entry with file packages/demo/src/index.ts,
  name AiFailure, reason "fixture reason" and that expires, used with the source `export type AiFailure = string;`.

  Scenario: [CA-01] a function that spells an initialism as a word is reported (invalid)
    Given an entry whose line 1 is `export function toJsonSchema(value: string): string { return value; }`
    When the rule runs
    Then there is exactly one finding: rule casing, file packages/demo/src/index.ts, line 1, name toJsonSchema
    And its message holds "write toJSONSchema" and "PC-063"

  Scenario: [CA-02] types that spell an initialism as a word are reported (invalid)
    Given an entry with `export type AiFailure = string;`, `export interface RpcUnavailable { readonly at: number }`
    and `export declare class McpFailure {}`
    When the rule runs
    Then the findings are AiFailure → AIFailure, RpcUnavailable → RPCUnavailable and McpFailure → MCPFailure

  Scenario: [CA-03] names cased as on the platform pass, initialisms, plurals and look-alikes among them (valid)
    Given an entry with `export const jsonSource = 1;`, `export const mcpTool = 2;`,
    `export function toJSONSchema(): void {}`, `export type AIFailure = string;`,
    `export const DEFAULT_RELEASE_DEADLINE_MS = 5;` and
    `export interface Keys { id: string; ids: string[]; idleTtl: number; identity: string; userIDs: string[]; baseURLs: string[]; base64URL: string; sha256ID: string; jsonURL: string; isHttps: boolean; utf8x: string }`
    When the rule runs
    Then there is no finding
    And there are 17 public names

  Scenario: [CA-04] a camelCase type and snake_case members are reported (invalid)
    Given an entry with `export interface retryPolicy { max_attempts: number; _tag: string }`
    When the rule runs
    Then the findings are retryPolicy → RetryPolicy, retryPolicy.max_attempts → maxAttempts and retryPolicy._tag → tag

  Scenario: [CA-05] UPPER_SNAKE is for a constant that is no function, PascalCase for types and constructors (invalid)
    Given an entry with `export function ParseThing(): void {}`, `export let MAX_SIZE = 1;`,
    `export const max_size = 2;`, `export const Defaults = { size: 1 };` and
    `export const READ_ALL = (): number => 1;`
    When the rule runs
    Then the findings are ParseThing → parseThing, MAX_SIZE → maxSize, max_size → maxSize, Defaults → defaults and
    READ_ALL → readAll

  Scenario: [CA-06] constant members and constructors keep their platform casing (valid)
    Given an entry with `export const ExitCode = { OK: 0, TYPE_ERRORS: 3 } as const;`,
    `export type ExitCode = (typeof ExitCode)[keyof typeof ExitCode];`,
    `export declare class Limits { static readonly MAX_SIZE: number }`,
    `export declare const Pool: new () => object;`, `export interface Host { Pool: new () => object }` and
    `export declare const codes: { readonly NOT_FOUND: 4 };`
    When the rule runs
    Then there is no finding
    And the public names are exactly ExitCode, ExitCode.OK, ExitCode.TYPE_ERRORS, Limits, Limits.MAX_SIZE, Pool, Host,
    Host.Pool, codes and codes.NOT_FOUND

  Scenario: [CA-07] functions and instance data are no constants, readonly or not (invalid)
    Given an entry with `export interface Box { MAX: number; readonly RUN: () => void; Label: string; readonly BASE_URL: string }`
    and `export declare class Vault { readonly MAX_SIZE: number }`
    When the rule runs
    Then the findings are Box.MAX → max, Box.RUN → run, Box.Label → label, Box.BASE_URL → baseURL and
    Vault.MAX_SIZE → maxSize

  Scenario: [CA-08] initialisms and their plurals inside member names are reported (invalid)
    Given an entry with `export interface Keys { userIds: string[]; baseUrls: string[]; testId: string; packageJsonPath: string; httpUrl: string; Id: string }`
    When the rule runs
    Then the findings are Keys.userIds → userIDs, Keys.baseUrls → baseURLs, Keys.testId → testID,
    Keys.packageJsonPath → packageJSONPath, Keys.httpUrl → httpURL and Keys.Id → id

  Scenario: [CA-09] members of a dependency or of the library, hidden members and data keys are not judged (exceptional)
    Given the package file node_modules/fake-host/package.json with name fake-host and types ./index.d.ts
    And the package file node_modules/fake-host/index.d.ts with `export interface HostShape { message_id: string }`
    And an entry with these lines:
      """ts
      import type { HostShape } from 'fake-host';
      export type { HostShape } from 'fake-host';
      export interface Own extends HostShape { ok: boolean }
      export interface Keys { 'no-ambient-clock': boolean; '~standard': number; $schema: string; [Symbol.iterator](): void; 1: string }
      export declare class Vault extends Error { private user_id: string; protected base_url: string; #json_id: number }
      export declare const table: Readonly<Record<'a_b' | 'c_d', number>>;
      """
    When the rule runs
    Then there is no finding
    And the public names are exactly Own, Own.ok, Keys, Keys.$schema, Vault and table

  Scenario: [CA-10] union parts, static members, object members and two declarations on one line are judged (invalid)
    Given an entry with these lines:
      """ts
      export type Reply = { ok_value: 1 } | { error_value: 2 };
      export declare class Vault { static make_one(): void }
      export const files = { read_all: (): number => 1 };
      export type Pair = { raw_id: 1 } | { raw_id: 2 };
      """
    When the rule runs
    Then the findings are exactly Reply.ok_value → okValue, Reply.error_value → errorValue, Vault.make_one → makeOne,
    files.read_all → readAll and Pair.raw_id → rawID twice, both at line 4

  Scenario: [CA-11] a declaration is reported once, after its declaring type, and a renamed export by its public name (invalid)
    Given a package with the exports "." to src/index.ts and "./extra" to src/extra.ts
    And src/base.ts with the lines:
      """ts
      interface Base { testId: string }
      export interface First extends Base {}
      export interface Second extends Base {}
      export function toJSON(): void {}
      """
    And src/index.ts with `export type { First, Second } from './base.ts';` and
    `export { toJSON as to_json } from './base.ts';`
    And src/extra.ts with `export type { First } from './base.ts';`
    When the rule runs
    Then the file, line and name of the findings are exactly packages/demo/src/base.ts 1 Base.testId and
    packages/demo/src/base.ts 4 to_json

  Scenario: [CA-12] an exception that has not expired warns on every run (valid)
    Given the exception list holds the sample entry E(9999-12-31)
    When the rule runs twice
    Then neither run has a finding
    And console.warn was called exactly twice, each time with
    "lint:api/casing warning: packages/demo/src/index.ts AiFailure is excepted until 9999-12-31: fixture reason"

  Scenario: [CA-13] an exception ends after its day, and a leap day is a day (invalid)
    Given the exception list holds E(2030-05-05)
    When the rule judges on 2030-05-05
    Then there is no finding and one warning
    And on 2030-05-06 there is exactly one finding for AiFailure, whose message holds "expired on 2030-05-05"
    And with E(2000-01-01) the rule itself, run today, reports AiFailure
    And with E(2028-02-29) there is no finding on 2028-02-29

  Scenario: [CA-14] an entry that tolerates nothing is reported (invalid)
    Given the exception list holds E(9999-12-31), the same entry with the name Gone, and the same entry with the file
    packages/demo/src/other.ts
    When the rule runs
    Then the file, line and name of the findings are exactly tools/scripts/lint-api-casing-allow.json 1 Gone and
    tools/scripts/lint-api-casing-allow.json 1 AiFailure
    And the first message holds "remove it"

  Scenario: [CA-15] a list that cannot be read is an error that names the list and the entry (exceptional)
    Given the exception list is the text "{ not json", or "{}", or a list with one of these: E(9999-12-31) with a blank
    reason, E(31/12/2026), E(2030-02-31), E(2030-13-01) or null, or a list with E(9999-12-31) and then E(2030-01-01)
    When the rule runs
    Then each run throws, and the message holds tools/scripts/lint-api-casing-allow.json
    And for each of the five lists with one bad entry the message holds "entry 0"
    And for the repeated pair it holds "entry 1"

  Scenario: [CA-16] the repository passes with its exception list, and not on an empty input (valid)
    Given the repository and its exception list
    When the rule runs over it
    Then there is no finding
    And there are at least 500 public names, among them run, retry, wire, fakeClock and ExitCode.OK

  Scenario: [CA-17] the rule is registered with the API check (valid)
    Given the list of rules the API check runs
    Then it holds the casing rule, whose id is casing

  Scenario: [CA-18] every written alias of one declaration is a name of its own (invalid)
    Given a package with the exports "." to src/index.ts and "./extra" to src/extra.ts
    And src/base.ts with `export function toJSON(): void {}`
    And src/index.ts with `export { toJSON as to_json } from './base.ts';`
    When the rule runs with src/extra.ts holding `export { toJSON as to_json } from './base.ts';`
    Then there are exactly two findings to_json → toJSON, both at line 1 of base.ts
    And with `export { to_json } from './index.ts';`, which passes the alias on, there is exactly one
    And with `export { toJSON } from './base.ts';` there is exactly one

  Scenario: [CA-19] a merged property carries every name that was written (invalid)
    Given an entry with these lines:
      """ts
      export type Combined = { raw_id: 1 } & { raw_id: 1 };
      export declare class Cache { get max_size(): number; set max_size(value: number) }
      """
    When the rule runs
    Then the findings are exactly Combined.raw_id → rawID twice at line 1 and Cache.max_size → maxSize twice at line 2
