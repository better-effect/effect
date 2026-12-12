Feature: lint:api/no-enum: a public TypeScript enum is a finding, a string literal union is not (PC-030)
  The rule reads what the published packages expose and checks the types a consumer can see.
  1. Each entry of the public view is read; an entry without a source file or a module is passed over.
  2. Every export of an entry is taken under its public name, with aliases resolved to their target.
  3. An enum declaration is ours when it is in no node_modules folder and not in a TypeScript default library.
  4. From the type of every export, the types it names are followed through members, signature parameters and returns, type arguments, unions, intersections, base types and aliases; each type is visited once.
  5. A type whose symbol is an enum records its declaration; a type from a default library or a node_modules folder is not descended into, but its type arguments still are.
  6. An own enum found this way is one finding per declaration, bound to the first export that reaches it, with exports sorted by name in the en locale.
  7. The file of a finding is the file of the declaration, relative to the root, and the line is the 1-based line of the declaration start, which includes export, declare and const.
  8. The name of a finding is the name of the enum, and the message names a string literal union and PC-030.
  9. An exporting declaration that carries a @mirrors tag is exempt, through the existing exemption of the mirrors-tag rule.
  10. An enum that no public export names or reaches gives no finding.

  Unless a step says otherwise, a temporary root holds the repository's tsconfig.base.json and a package "demo" with the export shape of a real package, and a Given line is a line of packages/demo/src/index.ts. "The rule runs" means the check of the root with this rule only, and every finding has the rule "no-enum".

  Scenario: [NE-01] a declared enum and a declared const enum are one finding each at their lines (invalid)
    Given src/index.ts line 1 is "export declare enum Mode { Fast = 'fast' }"
    And line 2 is "export declare const enum Level { Low = 0 }"
    When the rule runs
    Then there are exactly two findings, with the names "Mode" at line 1 and "Level" at line 2
    And each message contains "string literal union" and "PC-030"
    And the first finding prints starting with "packages/demo/src/index.ts:1: lint:api/no-enum Mode:"

  Scenario: [NE-02] an unexported enum used by an exported interface is a finding bound to the interface (invalid)
    Given src/index.ts line 1 is "declare enum Mode { Fast = 'fast' }"
    And line 2 is "export interface Options { readonly mode?: Mode }"
    When the rule runs
    Then there is exactly one finding, with the name "Mode" and line 1
    And its exportName is "Options", its packageName is "@better-effect/demo" and its subpath is "."

  Scenario: [NE-03] an enum of a host package is not ours (valid)
    Given the package "demo" has the file node_modules/fake-host/package.json with the text
      """
      {"name":"fake-host","types":"./index.d.ts"}
      """
    And the file node_modules/fake-host/index.d.ts with the line "export declare enum HostMode { A = 'a' }"
    And src/index.ts line 1 is "export type { HostMode } from 'fake-host';"
    And line 2 is "export interface Wrap { readonly mode: HostMode }"
    When the rule runs
    Then there is no finding

  Scenario: [NE-04] a string literal union and a const object are accepted (valid)
    Given src/index.ts line 1 is "export type Speed = 'fast' | 'slow';"
    And line 2 is "export const Speeds = { Fast: 'fast' } as const;"
    When the rule runs
    Then there is no finding

  Scenario: [NE-05] an enum reached through a parameter, a return type, an array, an alias, a nested member, a member type or an inferred constant is one finding each, once (invalid)
    Given src/index.ts holds the lines
      """
      export declare enum PMode { P = 'p' }
      export declare enum RMode { R = 'r' }
      export declare enum AMode { A = 'a' }
      export declare enum TMode { T = 't' }
      export declare enum NMode { N = 'n' }
      export declare enum MMode { Fast = 'fast' }
      export declare enum IMode { Choice = 'c' }
      export declare enum SMode { S = 's' }
      export function take(mode: PMode): void {}
      export declare function give(): RMode;
      export interface Bag { items: readonly AMode[] }
      export type Alias = TMode;
      export interface Outer { inner: { mode: NMode } }
      export interface UsesMember { kind: MMode.Fast }
      export const chosen = IMode.Choice;
      export interface First { mode: SMode }
      export interface Second { mode: SMode }
      """
    When the rule runs
    Then there are exactly eight findings, one per enum declaration, with the names "PMode", "RMode", "AMode", "TMode", "NMode", "MMode", "IMode" and "SMode" at lines 1 to 8
    And the finding of "SMode" is one finding reached by two exports, with the exportName "First"

  Scenario: [NE-06] an enum that no public export reaches is not a finding (valid)
    Given src/index.ts line 1 is "declare enum Unused { U = 'u' }"
    And line 2 is "declare enum Secret { S = 's' }"
    And line 3 is "export declare class Keeper { private mode: Secret }"
    When the rule runs
    Then there is no finding

  Scenario: [NE-07] types that refer to each other in a cycle end the walk and give one finding (exceptional)
    Given src/index.ts line 1 is "export declare enum Kind { K = 'k' }"
    And line 2 is "export interface A { b: B; kind: Kind }"
    And line 3 is "export interface B { a: A }"
    When the rule runs
    Then there is exactly one finding, with the name "Kind" and line 1

  Scenario: [NE-08] a @mirrors tag on the exporting declaration exempts the finding (valid and invalid)
    Given src/index.ts line 1 is "export declare enum EMode { E = 'e' }"
    And line 2 is "/** @mirrors keyv */"
    And line 3 is "export interface Tagged { mode: EMode }"
    And line 4 is "export interface Untagged { mode: EMode }"
    When the rule runs
    Then there is exactly one finding, with the name "EMode" and line 1, bound to the untagged interface
    And its exportName is "Untagged", its packageName is "@better-effect/demo" and its subpath is "."

  Scenario: [NE-09] an enum of an own module that is re-exported is a finding in the file of its declaration (invalid)
    Given the package "demo" has the file src/mode.ts with the line "export declare enum Mode { Fast = 'fast' }"
    And src/index.ts with the line "export { Mode } from './mode.ts';"
    When the rule runs
    Then there is exactly one finding, in the file "packages/demo/src/mode.ts" at line 1

  Scenario: [NE-10] the repository has no public enum (valid)
    Given the repository at the head of the branch
    When the check runs on the repository with this rule only
    Then the formatted findings are an empty list

  Scenario: [NE-11] the rule is registered (valid)
    Given the rule registry
    When it is read
    Then it contains this rule
    And the id of the rule is "no-enum"
    And it still contains the rules "casing", "mirrors-tag", "signal-in-options", "callback-signal-last" and "sync-twin-naming"
