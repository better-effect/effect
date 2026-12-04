Feature: lint:api reader and runner: the public signatures of every published package go through every registered rule (G8 §1, §6 item 9; QS-34)
  The CI API check reads what our published packages really expose and hands it to rules.
  1. Every folder under packages/ whose package.json is not "private": true is a published package.
  2. Its shipped code entries are the keys of "publishConfig.exports", or of "exports" when there is none. A string value ending in ".json" is metadata. Each shipped key takes its source file from the "@better-effect/source" condition of the same key in "exports". A key found only in "exports" is workspace-only and is skipped.
  3. A shipped key without a source condition, a source file that does not exist or that the compiler cannot load, and a repository with no entry at all are errors named ApiCheckError.
  4. The compiler options come from tsconfig.base.json in the root; a missing or invalid file is an ApiCheckError.
  5. One TypeScript program is built over all entry files.
  6. The exports of each entry are read under their public names, with re-exports resolved.
  7. Functions and function-typed values give one signature per call signature, so an overload implementation is left out. A class gives its constructors. A class, interface or type alias gives its own declared methods, without private, protected and "#" members.
     A type-only export gives no function or constructor signature, and keeps the methods of its type.
  8. Each signature has a file relative to the root, a 1-based line and its parameters, shown as the declaration emit would write them.
  9. Signatures are sorted by file, line and name.
  10. Every rule is called once with the same view; the findings of all rules are sorted by file, line and rule.
  11. A finding prints as "<file>:<line>: lint:api/<rule> <name>: <message>".

  In scenarios LA-01 to LA-08 a temporary root holds the repository's tsconfig.base.json, and every package has the export shape of a real package. A package is named "demo" unless a step says otherwise.

  Scenario: [LA-01] functions and function-typed values are public signatures, other values are not (valid)
    Given src/index.ts line 1 is "export interface TimeoutOptions { readonly signal?: AbortSignal }"
    And line 2 is "export function timeout(op: string, ms: number, options?: TimeoutOptions): void {}"
    And line 3 is "export const go: (target: string, ...rest: readonly number[]) => void = () => {};"
    And line 4 is "export const LIMIT = 3;"
    When the check runs with no rule
    Then the only entry is the "." export of "@better-effect/demo"
    And the signatures are exactly "timeout" at line 2 with the parameters op (string), ms (number) and options (TimeoutOptions, optional)
    And "go" at line 3 with the parameters target (string) and rest (readonly number[], rest)
    And both have the kind "function" and the file "packages/demo/src/index.ts"
    And there is no signature for "LIMIT" and no finding

  Scenario: [LA-02] default parameters are shown as the declaration emit writes them (valid)
    Given src/index.ts line 1 is "export function take(source: string, limit = 3): void {}"
    And line 2 is "export function lead(limit = 3, source: string): void {}"
    And line 3 is "export function leadAnn(limit: number = 3, source: string): void {}"
    And line 4 is "export function leadUnion(limit: number | undefined = 3, source: string): void {}"
    And line 5 is "export function tailAnn(source: string, limit: number = 3): void {}"
    When the check runs
    Then take has source (string, required) and limit (number, optional)
    And lead, leadAnn and leadUnion each have limit (number | undefined, required) and source (string, required)
    And tailAnn has source (string, required) and limit (number, optional)
    And the TypeScript declaration emit of the same text, with the repository's compiler options, writes the lines
      """
      export declare function take(source: string, limit?: number): void;
      export declare function lead(limit: number | undefined, source: string): void;
      export declare function leadAnn(limit: number | undefined, source: string): void;
      export declare function leadUnion(limit: number | undefined, source: string): void;
      export declare function tailAnn(source: string, limit?: number): void;
      """

  Scenario: [LA-03] the implementation of an overloaded function is not public (valid)
    Given src/index.ts line 1 is "export function pick(value: string): string;"
    And line 2 is "export function pick(value: string, options: PickOptions): string;"
    And line 3 is "export function pick(value: string, options?: PickOptions): string { return value; }"
    And line 4 is "export interface PickOptions { readonly trim?: boolean }"
    When the check runs
    Then exactly two signatures are named "pick", at line 1 with one parameter and at line 2 with two
    And none is at line 3

  Scenario: [LA-04] own methods and constructors are signatures, other members are not (valid)
    Given src/index.ts line 1 is "export interface Base { start(): void }"
    And line 2 is "export interface Clock extends Base { sleep(ms: number): Promise<void>; readonly onTick?: (at: number) => void; readonly now: number }"
    And line 3 is "export type Timer = { cancel(reason?: unknown): void };"
    And line 4 is "export { Pool } from './pool.ts';"
    And src/pool.ts declares "export class Pool" with, on lines 2 to 6, "constructor(size: number) {}", "acquire(): void {}", "private drain(): void {}", "protected grow(): void {}" and "#reset(): void {}"
    When the check runs
    Then the signatures are exactly the methods Base.start, Clock.sleep and Timer.cancel, the constructor Pool.constructor and the method Pool.acquire
    And Pool.constructor is at line 2 and Pool.acquire at line 3 of "packages/demo/src/pool.ts"

  Scenario: [LA-05] a renamed re-export has its public name and its defining place (valid)
    Given src/index.ts line 1 is "export { run as start } from './run.ts';"
    And line 2 is "function hidden(target: string): void {}"
    And src/run.ts line 1 is "export function run(target: string): void {}"
    When the check runs
    Then the only signature is named "start", with the file "packages/demo/src/run.ts" and line 1

  Scenario: [LA-06] the shipped export map decides what is public (valid)
    Given "demo" whose exports are "." to src/index.ts with "export function one(): void {}", "./extra" to src/extra.ts with "export function two(): void {}", "./internal" to src/internal.ts with "export function inner(): void {}" and "./package.json"
    And the publishConfig.exports of "demo" holds ".", "./extra" and "./package.json" only
    And "other", with "export function three(): void {}" and a package.json without publishConfig
    And "hidden", with "export function four(): void {}" and a package.json with "private": true
    When the check runs
    Then the entries are demo ".", demo "./extra" and other ".", each with the absolute path of its source
    And the signatures are demo "two", demo "one" and other "three", in that order

  Scenario: [LA-07] every rule sees the same view and the findings are sorted and formatted (valid)
    Given src/index.ts line 1 is "export function good(): void {}" and line 2 is "export function bad(): void {}"
    And a rule "flag" that reports "bad" with the message "rename it to good"
    And a rule "early" that reports "good" with the message "first"
    And a rule "spy" that records what it receives and reports nothing
    When the check runs with the rules "flag", "early" and "spy"
    Then the findings are "early" on line 1 for "good" and then "flag" on line 2 for "bad"
    And the second finding prints as "packages/demo/src/index.ts:2: lint:api/flag bad: rename it to good"
    And "spy" was called once with the root, the entries and the signatures of the report
    And its program has the source file of the first entry

  Scenario Outline: [LA-08] a root that cannot be checked throws ApiCheckError (exceptional)
    Given <root>
    When the check runs with no rule
    Then it throws an error named "ApiCheckError" whose message contains <fragments>
    And it returns no report

    Examples:
      | case                                   | root                                                                                     | fragments                                                  |
      | no packages                            | a root without a packages folder                                                          | "no published package", "nothing to check"                 |
      | only private packages                  | a root whose only package "hidden" has "private": true                                    | "no published package", "nothing to check"                 |
      | missing entry file                     | "demo" whose "." export points to src/missing.ts, which is not written                    | "packages/demo/src/missing.ts"                             |
      | export without the source condition    | "demo" with a valid "." and a "./extra" export that has only "types" and "import"         | "packages/demo/package.json", "./extra", "@better-effect/source" |
      | string code export                     | "demo" with a valid "." and "./utils" written as the string "./dist/utils.js"             | "./utils", "@better-effect/source"                         |
      | no compiler options                    | a valid "demo" in a root whose tsconfig.base.json was deleted                             | "tsconfig.base.json"                                       |
      | published key with no source mapping   | "demo" whose publishConfig.exports has "." and "./extra" while its exports has "." only   | "packages/demo/package.json", "./extra", "@better-effect/source" |
      | source that is a directory             | "demo" with a valid "." and a "./missing" export whose "@better-effect/source" is the existing directory "./src" | "packages/demo/package.json", "./missing", "packages/demo/src" |

  Scenario Outline: [LA-10] a type-only export is not callable (invalid)
    Given src/factory.ts line 1 is "export class Factory { constructor(seed: number) {} build(): void {} }"
    And line 2 is "export function make(name: string): void {}"
    And src/index.ts line 1 is <export>
    When the check runs
    Then the only signature is the method "Factory.build", with the file "packages/demo/src/factory.ts" and line 1
    And there is no "Factory.constructor" and no "make"

    Examples:
      | form                       | export                                                |
      | on the whole declaration   | "export type { Factory, make } from './factory.ts';"   |
      | on each specifier          | "export { type Factory, type make } from './factory.ts';" |

  Scenario: [LA-11] [regression] a signature a library gives is placed at our declaration (valid)
    Given a temporary root whose package "demo" has in src/index.ts line 1 "export class Derived extends Error {}"
    And line 2 "export const parse: typeof parseInt = parseInt;"
    When the check runs
    Then the signatures, sorted by name and then by number of parameters, are exactly these three
    And "Derived.constructor", kind "constructor", at line 1 with message (string, optional)
    And "Derived.constructor", kind "constructor", at line 1 with message (string, optional) and options (ErrorOptions, optional)
    And "parse", kind "function", at line 2 with string (string, required) and radix (number, optional)
    And every signature has the file "packages/demo/src/index.ts" and there is no finding

  Scenario: [LA-12] [regression] a private or protected constructor is not public (valid)
    Given a temporary root whose package "demo" has in src/index.ts line 1 "export class Locked { private constructor() {} }"
    And line 2 "export class Guarded { protected constructor(seed: number) {} }"
    And line 3 "export function open(): void {}"
    When the check runs
    Then the only signature is "open", kind "function", at line 3

  Scenario: [LA-13] [regression] a leading default with a function type is written as the declaration emit writes it (valid)
    Given a temporary root whose package "demo" has in src/index.ts line 1 "export function after(callback: () => void = () => {}, label: string): void {}"
    When the check runs
    Then the only signature is "after" with callback ((() => void) | undefined, required) and label (string, required)
    And the TypeScript declaration emit of the same text, with the repository's compiler options, writes exactly the line
      """
      export declare function after(callback: (() => void) | undefined, label: string): void;
      """

  Scenario: [LA-09] the repository passes the check with the default rules (valid)
    Given the repository at the head of the branch
    And the expected entries are read by the scenario itself from the export maps of every published package.json under packages/
    When the check runs on the repository with the default rules
    Then the entries equal the expected ones
    And the formatted findings are an empty list
    And a second run with a recording rule gives at least one signature
    And that rule's program has a source file for every entry
