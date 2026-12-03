Feature: lint:api/mirrors-tag: a mirrored type names what it mirrors, and only then skips the other API rules (PC-107)
  A type that keeps the shape of a foreign package or host carries a "@mirrors <package or host>" doc tag.
  1. Every interface, type alias and class that an entry exports, with aliases followed, is read once. Declarations in a TypeScript default library or under a node_modules folder are not read.
  2. A "@mirrors" tag names a target when the rest of its line starts with a whole scoped package "@<scope>/<name>" in lowercase, or with a plain package or host name that starts with a letter or digit, followed by white space or the end of the text. The first such token is the target. Any other text, one that starts with "@" included, names no target.
  3. An export whose declaration has a tag with a target is mirrored. It has the package, the key of the entry, the export name, the first target, the file relative to the root and the 1-based line of the declaration without its doc comment. The target of a type alias is not followed.
  4. Each declaration of step 1, and each of its own members, that has a tag without a target is a finding with the rule "mirrors-tag". Its name is the export name, or "<export>.<member>", and it carries the package, the entry and the export name.
  5. The message says to write "@mirrors <package or host>" or to remove the tag, and names PC-107.
  6. The runner drops a finding of every other rule when its package, entry and export name equal those of a mirrored export. The display name is never split, and the file and line of the finding play no part.

  Unless a step says otherwise, a temporary root holds the repository's tsconfig.base.json and a package "demo", named "@better-effect/demo", with the export shape of a real package, a Given line is a line of packages/demo/src/index.ts, and "the file" is that path. A doc comment is a block comment that opens with two stars. "The check runs with" some rules means the check of the root with exactly those rules. "The mirrored exports" are the ones the rule lists for the same root. A "probe" is a rule of the spec, with the id "probe", that reports fixed findings of the package "@better-effect/demo": each has a name, a line, a file ("the file" unless said), an entry ("." unless said) and an export name (the part of the name before its first dot unless said).

  Scenario: [MT-01] a tag with a target makes a mirrored export and no finding (valid)
    Given line 1 is a doc comment holding "@mirrors keyv"
    And line 2 is "export interface Kv { set(key: string): void }"
    When the check runs with mirrors-tag
    Then there is no finding
    And the mirrored exports are exactly one, with the package "@better-effect/demo", the entry ".", the name "Kv", the target "keyv", the file and line 2

  Scenario: [MT-02] a tag without a target is a finding that carries its binding (invalid)
    Given line 1 is a doc comment holding "@mirrors"
    And line 2 is "export interface Kv { set(key: string): void }"
    When the check runs with mirrors-tag
    Then there is exactly one finding, with the rule "mirrors-tag", the package "@better-effect/demo", the entry ".", the export name "Kv", the file, line 2 and the name "Kv"
    And its message contains "@mirrors <package or host>" and "PC-107"
    And the finding prints starting with "packages/demo/src/index.ts:2: lint:api/mirrors-tag Kv:"
    And there is no mirrored export

  Scenario: [MT-03] a member, punctuation, a class, a following tag, a bare at sign and a lone scope name no target (invalid)
    Given line 1 is "export interface Message {"
    And line 2 is a doc comment holding "@mirrors", indented by two spaces
    And lines 3 and 4 are "  retry(): void;" and "}"
    And line 5 is a doc comment holding "@mirrors -"
    And line 6 is "export type Alias = string;"
    And line 7 is a doc comment holding "@mirrors"
    And line 8 is "export class Pool {}"
    And line 9 is a doc comment holding "@mirrors @deprecated use New instead"
    And line 10 is "export interface Old { a(): void }"
    And line 11 is a doc comment holding "@mirrors @"
    And line 12 is "export interface Bare { a(): void }"
    And line 13 is a doc comment holding "@mirrors @scope"
    And line 14 is "export interface Half { a(): void }"
    When the check runs with mirrors-tag
    Then the findings are exactly "Message.retry" at line 3, "Alias" at 6, "Pool" at 8, "Old" at 10, "Bare" at 12 and "Half" at 14
    And there is no mirrored export

  Scenario: [MT-04] a whole scoped package and a plain name are targets (valid)
    Given line 1 is a doc comment holding "@mirrors @standard-schema/spec", followed by "export interface Standard { readonly vendor: string }"
    And line 2 is a doc comment holding "@mirrors Workers queue messages", followed by "export type Message = { retry(): void };"
    When the check runs with mirrors-tag
    Then there is no finding
    And the targets of the mirrored exports are exactly "@standard-schema/spec" and "Workers"

  Scenario: [MT-05] a mention of the tag is no tag (valid)
    Given line 1 is a doc comment holding "The `@mirrors` tag marks host shapes; @mirrorsX is no tag."
    And line 2 is "export interface Doc { a(): void }"
    And line 3 is a doc comment holding "Mail \@mirrors"
    And line 4 is "export interface Other { a(): void }"
    And line 5 is "// @mirrors keyv"
    And line 6 is "export interface Line { a(): void }"
    When the check runs with mirrors-tag
    Then there is no finding
    And there is no mirrored export

  Scenario: [MT-06] only the findings of the tagged type are dropped (valid and invalid)
    Given line 1 is a doc comment holding "@mirrors keyv"
    And lines 2 to 4 are "export interface Kv {", "  set(key: string): void;" and "}"
    And lines 5 to 7 are "export interface Plain {", "  set(key: string): void;" and "}"
    When the check runs with a probe that reports "Kv" at line 2, "Kv.set" at line 3 and "Plain.set" at line 6
    Then the finding names are exactly "Plain.set"

  Scenario Outline: [MT-07] a tag without a whole target exempts nothing (invalid)
    Given line 1 is a doc comment holding "<tag>"
    And lines 2 to 4 are "export interface Kv {", "  set(key: string): void;" and "}"
    And lines 5 to 7 are "export interface Plain {", "  set(key: string): void;" and "}"
    When the check runs with mirrors-tag and a probe that reports "Kv" at line 2, "Kv.set" at line 3 and "Plain.set" at line 6
    Then the probe findings are exactly "Kv", "Kv.set" and "Plain.set"
    And the mirrors-tag findings are exactly "Kv"

    Examples:
      | tag                                  |
      | @mirrors                             |
      | @mirrors @deprecated use New instead |
      | @mirrors @                           |

  Scenario: [MT-08] the tag reaches the export through a re-export (valid)
    Given line 1 is "export type { Kv } from './kv.ts';"
    And lines 2 to 4 are "export interface Local {", "  set(): void;" and "}"
    And line 1 of packages/demo/src/kv.ts is a doc comment holding "@mirrors keyv"
    And lines 2 to 4 of that file are "export interface Kv {", "  set(key: string): void;" and "}"
    When the check runs with a probe that reports "Local.set" at line 3 of the file and "Kv.set" at line 3 of packages/demo/src/kv.ts
    Then the finding names are exactly "Local.set"

  Scenario: [MT-09] the findings of mirrors-tag itself are never dropped (exceptional)
    Given line 1 is a doc comment holding "@mirrors keyv"
    And line 2 is "export interface Kv {"
    And line 3 is a doc comment holding "@mirrors", indented by two spaces
    And lines 4 and 5 are "  set(key: string): void;" and "}"
    When the check runs with mirrors-tag and a probe that reports "Kv.set" at line 4
    Then the only finding is the mirrors-tag finding "Kv.set" at line 4

  Scenario: [MT-10] declarations we did not write are not read (exceptional)
    Given the package "demo" has the file node_modules/fake-host/package.json with the text
      """
      {"name":"fake-host","types":"./index.d.ts"}
      """
    And the file node_modules/fake-host/index.d.ts holds a doc comment holding "@mirrors", followed by "export interface Host { a(): void }"
    And line 1 is "export type { Host } from 'fake-host';"
    And line 2 is "export interface Own { b(): void }"
    When the check runs with mirrors-tag
    Then the check has read the signature "Own.b"
    And there is no finding
    And there is no mirrored export

  Scenario: [MT-11] the repository passes, and the Standard Schema mirrors are tagged (valid)
    Given the repository at the head of the branch
    When the check runs on the repository with mirrors-tag
    Then the formatted findings are an empty list
    And the sorted names of the mirrored exports with the target "@standard-schema/spec" are exactly "StandardIssue", "StandardJsonSchema", "StandardJsonSchemaOptions", "StandardPathSegment", "StandardResult" and "StandardSchema"

  Scenario: [MT-12] the rule is registered with the runner (valid)
    Given the default rules of the runner
    When they are read
    Then they contain this rule
    And the id of the rule is "mirrors-tag"

  Scenario: [MT-13] a member that a probe prints in a shared place follows the export, not the place (valid and invalid)
    Given lines 1 to 3 are "interface HostShape {", "  readSync(): void;" and "}"
    And line 4 is a doc comment holding "@mirrors node:fs"
    And line 5 is "export type Foreign = HostShape;"
    And line 6 is "export type Own = HostShape;"
    And line 7 is a doc comment holding "@mirrors"
    And line 8 is "export type Broken = HostShape;"
    When the check runs with mirrors-tag and a probe that reports "Foreign.readSync", "Own.readSync" and "Broken.readSync", all at line 2
    Then the probe findings left are exactly "Broken.readSync" and "Own.readSync"
    And the only mirrors-tag finding is "Broken" at line 8
    And the only mirrored export is "Foreign" of the entry ".", with the target "node:fs", the file and line 5

  Scenario: [MT-14] a tagged and an untagged declaration on one line are told apart (valid and invalid)
    Given line 1 is a doc comment holding "@mirrors keyv", followed by "export interface Kv { set(): void } export interface Mine { set(): void }"
    When the check runs with a probe that reports "Kv.set" and "Mine.set", both at line 1
    Then the finding names are exactly "Mine.set"

  Scenario Outline: [MT-15] each entry of each package gets its own result (invalid and valid)
    Given the package "demo" exports "." from src/index.ts and "./extra" from src/extra.ts
    And line 1 is a doc comment holding "@mirrors keyv"
    And lines 2 to 4 are "export interface Kv {", "  set(key: string): void;" and "}"
    And packages/demo/src/extra.ts holds <extra>
    And <neighbour>
    When the check runs with mirrors-tag and a probe that reports <reported>
    Then there is no mirrors-tag finding
    And the probe findings left are <left>
    And the mirrored exports are <mirrored>

    Examples:
      | case                               | extra                                                         | neighbour                                                                                                                                | reported                                                                                                                      | left                               | mirrored                                                                             |
      | different types under one name     | the lines "export interface Kv {", "  get(): string;" and "}" | there is no other package                                                                                                                | "Kv.set" of the entry "." at line 3 of the file and "Kv.get" of "./extra" at line 2 of extra.ts                               | exactly "Kv.get" of "./extra"      | exactly "Kv" of ".", target "keyv", the file, line 2                                 |
      | one type at two entries            | the line "export type { Kv } from './index.ts';"              | there is no other package                                                                                                                | "Kv.set" at line 3 of the file twice, for the entry "." and for the entry "./extra"                                           | none                               | "Kv" of "." and then "Kv" of "./extra", both with target "keyv", the file and line 2 |
      | one name and entry in two packages | the line "export type Extra = string;"                        | the package "other", named "@better-effect/other", exports at "." the lines "export interface Kv {", "  set(key: string): void;" and "}" | "Kv.set" of the package "demo" at line 3 of the file and "Kv.set" of the package "other" at line 2 of its entry, both for "." | exactly "Kv.set" of "other" at "." | exactly "Kv" of "demo" at ".", target "keyv", the file, line 2                       |

  Scenario: [MT-16] the export name is read from the compiler and never split out of the display name (valid and invalid)
    Given line 1 is a doc comment holding "@mirrors keyv"
    And lines 2 to 4 are "export interface Kv {", "  set(key: string): void;" and "}"
    And lines 5 to 7 are "interface Local {", "  get(): string;" and "}"
    And line 8 is
      """
      export type { Local as "Kv.extra" };
      """
    When the public view of the root is read
    Then its signatures include "Kv.set" with the export name "Kv" and the entry "."
    And they include "Kv.extra.get" with the export name "Kv.extra" and the entry "."
    And the only mirrored export is "Kv" of the entry ".", with the target "keyv", the file and line 2
    When the check runs with a probe that reports "Kv.set" with the export name "Kv" at line 3 and "Kv.extra.get" with the export name "Kv.extra" at line 6
    Then the finding names are exactly "Kv.extra.get"
    And that finding prints starting with "packages/demo/src/index.ts:6: lint:api/probe Kv.extra.get:"
