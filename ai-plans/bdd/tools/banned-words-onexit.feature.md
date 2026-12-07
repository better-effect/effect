Feature: onExit is only the exit mode option of scope (DL-55, PC-119, lint plan §3.4 row 3)
  The name onExit means one thing in our API: the exit mode option of scope(fn, { onExit }).
  The callback of the process-main recipe is onShutdown. The banned-words check therefore accepts
  onExit in two code places only: a property of the interface or type named ScopeOptions, and a
  property of the object literal that is the second argument of a call to scope. Everywhere else
  in the scanned files it is a finding with the id "be/banned-word", the word "onExit" and a fix
  text that says "use onShutdown". In prose (README, docs/migration, docs/agent-guide, docs/rules,
  and the texts of the lint mapping) it is accepted only inside a code span or fenced block that
  calls scope(. The scanned files are the ones of the banned-words check; fixtures stay ignored.

  Scenario: [OE-01] ScopeOptions may declare onExit (valid, DL-55)
    Given packages/demo/src/index.ts exports an interface ScopeOptions with a property onExit
    And a type alias ScopeOptions whose literal has a property onExit in another file
    When the check runs
    Then it exits 0

  Scenario: [OE-02] a scope call may pass onExit in its options (valid, DL-55)
    Given a package source calls scope(fn, { onExit: 'join' })
    When the check runs
    Then it exits 0

  Scenario: [OE-03] an exported options interface with onExit is a finding (invalid, PC-119)
    Given packages/demo/src/main.ts exports an interface RunMainOptions with a property onExit
    When the check runs
    Then it exits 1 and prints "packages/demo/src/main.ts:<line>: be/banned-word" with the word "onExit"
    And the fix text says "use onShutdown"

  Scenario: [OE-04] passing onExit to another call is a finding (invalid, PC-119)
    Given a package source calls runMain(main, { onExit })
    And another call passes { onExit: 1 } as the second argument of wire
    When the check runs
    Then both lines are findings

  Scenario: [OE-05] onExit as the first argument of scope is a finding (invalid)
    Given a package source calls scope({ onExit: 'join' }, fn)
    When the check runs
    Then it is a finding, because only the second argument is the options

  Scenario: [OE-06] an exported name or a local name onExit is a finding (invalid)
    Given a package source exports a function named onExit
    And another source has a non-exported function with a parameter named onExit
    When the check runs
    Then each declaration is a finding

  Scenario: [OE-07] reading options.onExit is not a finding (exceptional)
    Given a package source reads the member with the expression options.onExit
    When the check runs
    Then it exits 0, because the name is declared, and checked, where the options type lives

  Scenario: [OE-08] doc prose with onExit is a finding (invalid)
    Given docs/migration/guide.md line 3 says "The onExit callback runs last"
    When the check runs
    Then it exits 1 and reports "docs/migration/guide.md:3" with the word "onExit"

  Scenario: [OE-09] a README with onExit is a finding (invalid)
    Given packages/demo/README.md line 2 says "Pass onExit to the runner"
    When the check runs
    Then it reports that README with line 2

  Scenario: [OE-10] a code span that calls scope( may mention onExit (valid)
    Given a doc line says "Use `scope(fn, { onExit: 'join' })` to wait for children"
    When the check runs
    Then it exits 0

  Scenario: [OE-11] a code span that does not call scope( is a finding (invalid)
    Given a doc line says "Write `runMain(main, { onExit })` for a hook"
    When the check runs
    Then that line is a finding

  Scenario: [OE-12] the onExit of a prose sentence next to a scope span is still a finding (exceptional)
    Given a doc line says "onExit is the exit mode, see `scope(fn)`"
    When the check runs
    Then that line is a finding, because the word is outside the code span

  Scenario: [OE-13] a fenced block that calls scope( may mention onExit (valid)
    Given a doc has a fenced block whose code calls scope(fn, { onExit: 'abort' }) over several lines
    When the check runs
    Then it exits 0

  Scenario: [OE-14] a fenced typescript block that passes onExit elsewhere is a finding (invalid)
    Given a doc has a fenced ts block with scope(fn, { onExit: 'join' }) and runMain(main, { onExit })
    When the check runs
    Then only the runMain line of the block is a finding, with its line number in the doc

  Scenario: [OE-15] lint mapping: the Effect member name is data, replacement prose is not (valid and invalid)
    Given packages/lint/src/mapping has an entry with member: 'onExit'
    And a replacement text that says "use `scope(fn, { onExit: 'abort' })`"
    When the check runs
    Then it exits 0
    But a replacement text that says "write the onExit hook" is a finding with its line

  Scenario: [OE-16] fixture and build folders are ignored (exception)
    Given packages/demo/src/fixtures/a.ts and docs/migration/__fixtures__/a.md use onExit freely
    When the check runs
    Then it exits 0

  Scenario: [OE-17] an allow-list entry hides a known onExit hit until it expires (exceptional)
    Given the allow-list names the file, the matching text, a reason and expires "2099-01-01"
    When the check runs
    Then the hit is not a finding
    But with expires "2000-01-01" it is a finding that says "allow-list entry expired 2000-01-01"

  Scenario: [OE-18] the word list has an onExit entry that points to onShutdown (valid)
    Then BANNED_WORDS has an entry for "onExit" whose fix text says "use onShutdown"
    And the existing entry for "adapter" is unchanged

  Scenario: [OE-19] a clean tree and the repository itself pass (valid)
    Given sources that use onExit only in the two accepted places
    When the check runs
    Then it prints "banned words: 0 findings"
