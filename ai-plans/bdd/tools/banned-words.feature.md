Feature: Banned words in our API, docs and agent guide (DL-51, G3 CC-08, lint plan §3.4 row 2)
  Some words must not appear in what we publish. The first one is "adapter": we say airlock
  (inbound or outbound) or recipe instead. The check reads the exported names of packages/<name>/src,
  the string texts of the lint mapping (packages/lint/src/mapping/**, they are agent-facing docs),
  packages/<name>/README.md, docs/migration/**, docs/agent-guide/** and docs/rules/** when present.
  Matching ignores case. Each finding has id "be/banned-word", file:line, the word and the fix text.

  Scenario: [BW-01] the word in an exported name is a finding (DL-51)
    Given packages/demo/src/index.ts exports a function named "makeHttpAdapter"
    When the check runs
    Then it exits 1 and prints "packages/demo/src/index.ts:<line>: be/banned-word" with the word "adapter"
    And the line says "say airlock (inbound or outbound) or recipe"

  Scenario: [BW-02] the word in doc prose is a finding (DL-51)
    Given docs/migration/guide.md line 3 says "Use the Node adapter to run it"
    When the check runs
    Then it exits 1 and reports "docs/migration/guide.md:3"

  Scenario: [BW-03] the word in a package README is a finding (DL-51)
    Given packages/demo/README.md mentions "adapters"
    When the check runs
    Then it reports that README with its line number

  Scenario: [BW-04] the word in the agent guide is a finding (DL-51)
    Given docs/agent-guide/llms.txt mentions "Adapter"
    When the check runs
    Then it reports that file

  Scenario: [BW-05] the word in a lint mapping text is a finding (DL-51, mapping texts are agent-facing)
    Given a string in packages/lint/src/mapping/fates.ts says "use `@better-effect/adapter-node`"
    When the check runs
    Then it reports that file and the line of the string

  Scenario: [BW-06] matching ignores case (DL-51)
    Given doc lines with "ADAPTER", "Adapter" and "adapter"
    When the check runs
    Then each of the three lines is a finding

  Scenario: [BW-07] the phrase "ports and adapters" is allowed (G8 EA-10)
    Given docs/migration/guide.md says "the design follows Ports and Adapters"
    When the check runs
    Then it exits 0 with no finding

  Scenario: [BW-08] a third-party package name is allowed (exception)
    Given a doc line says "install `@aws-sdk/lib-adapter-utils`" and a code line imports from "axios-fetch-adapter"
    When the check runs
    Then neither line is a finding
    But "@better-effect/adapter-node" on the same kind of line is a finding, because it is our own name

  Scenario: [BW-09] users' code in fixture folders is ignored (exception)
    Given packages/demo/src/fixtures/user.ts exports "httpAdapter" and docs/migration/__fixtures__/a.md says "adapter"
    When the check runs
    Then it exits 0

  Scenario: [BW-10] internal names and comments in package sources are not API (valid)
    Given packages/demo/src/index.ts has a non-exported function "adapterHelper" and a comment "adapter"
    When the check runs
    Then it exits 0

  Scenario: [BW-11] a clean tree passes (valid)
    Given packages, docs and READMEs without banned words
    When the check runs
    Then it exits 0 and prints "banned words: 0 findings"

  Scenario: [BW-12] the word list is one named constant with per-word exceptions
    Then BANNED_WORDS has an entry for "adapter" with the fix text "say airlock (inbound or outbound) or recipe"
    And the allowed phrase "ports and adapters"

  Scenario: [BW-13] an allow-list entry with an expiry date hides a known hit until it expires (exceptional)
    Given tools/scripts/banned-words-allow.json lists the file, the matching text, a reason and expires "2099-01-01"
    When the check runs
    Then that hit is not a finding
    But with expires "2000-01-01" the hit is a finding again and says "allow-list entry expired 2000-01-01"

  Scenario: [BW-14] a broken allow-list is an environment error (exceptional)
    Given tools/scripts/banned-words-allow.json is not valid JSON, or an entry has no expiry date
    When the check runs
    Then it exits 2 and prints "invalid banned-words allow-list"

  Scenario: [BW-15] an unknown option is a usage error (invalid)
    When the check runs with "--bogus"
    Then it exits 2 and prints "unknown option"

  Scenario: [BW-16] JSON output for agents
    When the check runs with "--json"
    Then stdout is one JSON array of { id, file, line, word, fix }

  Scenario: [BW-17] the repository itself passes and the check is an Nx target
    Then tools/project.json has a target "banned-words" that runs the check
    And the check run on this repository exits 0

Unit tests are generated from this BDD description.
