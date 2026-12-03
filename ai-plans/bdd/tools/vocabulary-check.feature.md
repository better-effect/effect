@tools @DL-170 @Q90 @Q109
Feature: vocabulary check, one name per meaning
  Each meaning has one public name (DL-170). The file "tools/scripts/vocabulary.json" lists each meaning with
  its chosen name, the banned synonyms, the places where the ban holds and the decisions that settled it. The
  check "tools/scripts/vocabulary-check.ts" reports a declared name that an entry bans in that place. Uses of a
  name are never findings. This is repository tooling with no upstream behaviour (ST-46), so no scenario has a
  @B- or @upstream tag.

  "A fixture" is a temporary git repository with the repository's tsconfig.base.json, whose packages have the
  export shape of a real package. "The duration entry" bans "timeoutMs", "detachGraceMs", "retryAfterMs",
  "idleMs" and the pattern [a-z](Ms|Millis|Milliseconds|Seconds|Secs)$ for members and parameters (DL-168).
  "The run options entry" bans "RunContext" in the default places and chooses "RunOptions" (Q59).

  Scenario: [V-01] a valid vocabulary file is read in order (valid)
    Given a version 1 file with two entries
    When it is read
    Then the entries keep their order, "decision" is split into ids and "bannedPattern" is a regular expression with the u flag
    And an entry without "where" holds for exports, classes, members and parameters
    And "g4Table" is read as "pending" or "active"

  Scenario Outline: [V-02] a malformed vocabulary file is rejected (invalid)
    Given a file with <defect>
    When it is read
    Then a VocabularyError names the defect and, for an entry defect, the entry index

    Examples:
      | defect                            |
      | invalid JSON                      |
      | "version" 2                       |
      | an entry without "meaning"        |
      | an entry without "name"           |
      | an entry without "banned"         |
      | an entry without "decision"       |
      | "banned" that is not a string list |
      | the pattern "(("                  |
      | the decision id "DL5"             |
      | no "g4Table"                      |
      | "g4Table" "on"                    |

  Scenario: [V-03] two entries with one meaning are rejected (invalid)
    Given two entries whose meanings differ only in case and outer spaces
    Then reading fails with duplicate meaning "<meaning>" at entries 0 and 1

  Scenario: [V-04] the decision ids and the entries must match (invalid)
    Given an entry that cites an id which is not in "decisions"
    Then reading fails with "unknown decision id <id> in entry <i>"
    Given a "decisions" id that no entry cites
    Then reading fails with "unused decision id <id>"

  Scenario Outline: [V-05] a banned name that no place can match is rejected (invalid)
    Given an entry with <defect>
    Then reading fails with a VocabularyError

    Examples:
      | defect                                                          |
      | the quoted name 'TimeoutError' banned for members only          |
      | the name "@better-effect/core/types" banned with no subpath place |
      | a place of the unknown kind "flag"                              |

  Scenario: [V-06] the committed vocabulary holds the seed of decided names (valid)
    Given the committed "tools/scripts/vocabulary.json"
    Then it parses, and every entry cites at least one id that is a key of "decisions"
    And for each seed row below, one entry has that name and cites at least those ids:
      airlock DL-05 DL-72; TimeoutLimitError DL-144 Q51; asResult DL-153; retryOnError DL-156; retryIf DL-156;
      @better-effect/core DL-166; a unit-free name (timeout, detachGrace, retryAfter, idle) DL-168;
      KeyValueStore DL-171 Q69; fromCallback DL-174; experimental DL-179; withSpan Q53 Q99; unwrap Q52;
      memo Q54; Topic Q55; Channel Q56; Gate Q57; Ok, Err, ok(), err(), 'failure' Q58; RunOptions Q59; map Q60;
      jitter Q62; assertOk Q64; assertFailure Q64; setTime Q65; whenEmpty Q66; delete Q67;
      generateText, generateObject, streamText Q70; McpUnsupportedError Q71; McpLimitError Q71;
      McpValidationError Q71; toTool Q72; toMcpTool Q72; IoErrorKind Q73b; DatagramSocketFailure Q73c;
      GeolocationFailure Q73d; toGeolocationFailure Q73d; DnsError Q73e; toDnsError Q73e;
      AsymmetricAlgorithm Q74; JwsAlgorithm Q74; RegisteredClaims Q74; WorkloadIdentityOptions Q74

  Scenario: [V-08] banned declared names of the public surface are found (valid)
    Given a source that declares the class "RunContext", the option "timeoutMs" and the parameter "retryAfterMs"
    When the surface is checked with the run options entry and the duration entry
    Then exactly those three are found, sorted by file and line, each with its chosen name and decision ids
    And the first reads "packages/demo/src/index.ts:1: vocabulary RunContext: use RunOptions (Q59)"

  Scenario: [V-09] a banned name counts only for the owners of its entry (valid)
    Given "set" banned for members of "FakeClock", declared by "FakeClock" and by "Store"
    Then only the member of "FakeClock" is found
    Given "remove" banned for members of "TaskMap*" except "TaskMapOptions"
    Then it is found in "TaskMap" and not in "TaskMapOptions"

  Scenario: [V-10] an error class and its name tag are found separately (valid)
    Given "TimeoutError" banned for classes and for literals of "*Error"
    Then a class "TimeoutError" built with NamedError('TimeoutError') is found as a class and as a literal
    And a literal of the type alias "AbortName" is not found

  Scenario: [V-11] the pattern needs a lower-case letter before the unit, and allowed names stay legal (valid)
    Given the members "timeoutMs", "ms" and "Seconds" and the parameter "intervalSecs"
    Then the duration entry finds "timeoutMs" and "intervalSecs"
    And with "timeoutMs" allowed it finds only "intervalSecs"

  Scenario: [V-12] every reachable declaration of every source entry is checked, for every package that reaches it (valid)
    Given an exported function whose option type is a non-exported interface of its package
    Then a banned member of that interface is found
    And two interfaces that refer to each other end the walk
    And a banned member behind four non-exported interfaces is found at its line
    And a banned class in the source of a second export "./extra" is found
    Given a package "alpha" that declares an interface and a package "zeta" whose function takes it
    Then its banned member is found once for the package place "alpha", "zeta" or none, and not for "other"
    And the same holds when "zeta" declares it and "alpha" takes it

  Scenario: [V-13] code blocks of documents are checked for declarations and imports (valid)
    Given a markdown text with a "ts" block that declares "class RunContext" and uses Error, Effect.Queue and clock.set,
    a "text" block that uses traced, and a "ts" block that imports "traced" from "@better-effect/core"
    Then only "RunContext" and the imported "traced" are found, each at its line of the markdown file

  Scenario: [V-14] export keys of published packages are checked (valid)
    Given a package with the export keys ".", "./types" and "./unstable", and an export "unstable_run"
    And a private package with the export key "./unstable"
    Then the keys "./types" and "./unstable" are found at their lines of package.json
    And "unstable_run" is found as an export
    And nothing of the private package is found

  Scenario: [V-15] an entry with an empty place list is for review only (valid)
    Given "UnsupportedError" banned with an empty "where" and a source that declares that class
    Then the file is accepted, the table says "review only", nothing is found and the run prints "1 entries are review only"

  Scenario: [V-16] an allow entry tolerates a name in one file until its last day (valid and invalid)
    Given the spec source "core.d.ts" declares "RunContext" and an allow entry for that file and name expires on 2026-12-31
    When the check runs on 2026-12-02 or on 2026-12-31
    Then it exits 0 and warns "warning: vocabulary allow entry 0 (<path>) tolerates RunContext until 2026-12-31: Drive edit" (DL-152)
    And an entry that lists another name tolerates nothing, so it exits 1 with the finding
    And the same name in "schedule.d.ts" is reported, while the one in "core.d.ts" stays tolerated

  Scenario: [V-17] an expired allow entry fails the run (invalid)
    Given an allow entry that expired on 2026-12-01
    When the check runs on 2026-12-02
    Then it exits 1 with "vocabulary allow entry 0 expired on 2026-12-01"

  Scenario: [V-18] an allowed name without a finding is only a notice (valid)
    Given an allow entry that also lists a name which is found nowhere
    Then the check exits 0 and prints "notice: allow entry 0 name <name> matched nothing"

  Scenario Outline: [V-19] a malformed allow file stops the run (exceptional)
    Given an allow file with <defect>
    Then the check exits 2 and the message names the defect and, for an entry defect, the entry and the field

    Examples:
      | defect                   |
      | invalid JSON             |
      | an entry without "reason" |
      | a name with "*"          |
      | the path "docs/*.d.ts"   |
      | the date "31-12-2026"    |
      | the date "2026-02-30"    |
      | the date "2026-13-01"    |

  Scenario: [V-20] the vocabulary renders as one table (valid)
    Given two entries, one for review only
    Then the render is a "generated" line and a table "| Meaning | Name | Banned | Where | Decision |" with one row each
    And "Banned" lists the banned names and the pattern or "none", "Where" the places or "review only", "Decision" the ids
    And a "|" inside a cell is escaped

  Scenario: [V-21] a stale table fails until it is written again (invalid and valid)
    Given a committed "docs/naming/vocabulary-table.md" that differs from the render
    Then the check exits 1 with "docs/naming/vocabulary-table.md is stale: run node tools/scripts/vocabulary-check.ts --write"
    When it runs with "--write"
    Then the file equals the render and the check exits 0

  Scenario Outline: [V-22] the glossary copy of the table follows the g4Table setting (valid and invalid)
    Given a glossary whose "### Vocabulary table" is <state>, "same" aside from cell spaces, and "g4Table" <setting>
    Then the comparison says <state> and the check <outcome>

    Examples:
      | setting | state   | outcome                                                                                                              |
      | pending | absent  | exits 0 with 'notice: G4 has no "### Vocabulary table" yet: paste docs/naming/vocabulary-table.md into Drive G4 (#829)' |
      | pending | same    | exits 0 with 'notice: G4 mirrors the vocabulary table: set g4Table to "active" (#829)'                                 |
      | pending | differs | exits 1                                                                                                              |
      | active  | absent  | exits 1 with 'G4 has no "### Vocabulary table": it is required once g4Table is "active"'                              |
      | active  | same    | exits 0 with no glossary notice                                                                                      |
      | active  | differs | exits 1                                                                                                              |

  Scenario: [V-23] the repository passes its own check (valid)
    Given the repository
    When "node tools/scripts/vocabulary-check.ts" runs
    Then it exits 0 and prints "vocabulary: <n> names, 0 findings, <t> tolerated" and "<r> entries are review only"
    And it warns once per entry of the committed allow file, whose reasons each name an issue
    And its glossary notices agree with the committed "g4Table"
