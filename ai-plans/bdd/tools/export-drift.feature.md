@DL-205 @ST-46
Feature: report-only drift between the pinned release and the conversion tables
  As the owner of the migration
  I want a list of the export names that the conversion tables miss or name wrongly
  So that the tables can be fixed where they are written
  A checkout is a git repository whose HEAD commit holds package.json files in folders under packages,
  each beside its src folder. The tables are the bundles under docs/architecture/conversion of a root.
  A run is main with --root, --upstream and --pin. Every fixture is committed, and its commit is the pin,
  unless a scenario says otherwise.
  No GIT_ variable of the caller reaches a fixture or a run.
  No `@B-` tag applies, because no ledger row covers a repository tool.

  Scenario: [ED-01] an export that no row of its module names is listed (valid)
    Given a module of the release with an export that no table row of that module names
    When a run ends
    Then "<module>.<name>" is listed under "exports no table names"

  Scenario: [ED-02] a row that names nothing the release exports is listed (valid)
    Given a table row whose name the release does not export from that module
    When a run ends
    Then "<module>.<name>" is listed under "rows the release does not export"

  Scenario: [ED-03] modules without a table and tables without a module are listed (valid)
    Given a module of the release with exports and no table, and a table for a module the release lacks
    When a run ends
    Then the first is listed once, with its export count, under "modules without a table"
    And the second is listed under "table modules the release lacks"

  Scenario: [ED-04] a grouping row covers its module (valid)
    Given a table with a row whose name starts with "*"
    When a run ends
    Then no name of that module is listed as missing or unknown
    And the module is counted under "modules covered by a grouping row"

  Scenario: [ED-05] an internal declaration is never drift (valid)
    Given a declaration with the "@internal" tag, which other modules also re-export by a star
    When a run ends
    Then its name is not listed as missing
    And a row that names it is not listed as unknown

  Scenario: [ED-06] a name cell with a kind or a destructuring counts for its names (valid)
    Given a name cell that carries a kind after the name and a name cell with a destructuring
    When a run ends
    Then the rows count for the name before the kind and for the bound names of the destructuring

  Scenario: [ED-07] every export form is read (valid)
    Given an alias, a namespace re-export, a default, a destructured const, a declaration file,
    a package nested in another package and a module in an "internal" folder
    When a run ends
    Then the alias, the namespace name, "default" and the bound names are exported
    And the declaration file is named without ".d"
    And the nested package has its own module ids, and its files never count for the package around it
    And nothing of the "internal" folder is listed

  Scenario: [ED-08] drift of any kind is a report, not a failure (valid)
    Given drift in every section
    When a run ends
    Then it exits 0, the report starts with the pin and the entries of every section are sorted by code units

  Scenario: [ED-09] a folder that is not the top of a checkout is refused (exceptional)
    Given a folder that does not exist, a folder that is not a git checkout and a subdirectory of a checkout at the pin
    When a run starts on each
    Then it exits 2 and prints the problem and the command that fetches the pin into that folder

  Scenario: [ED-10] a checkout of another commit is refused (invalid)
    Given a checkout whose HEAD is another commit than the pin
    When a run starts
    Then it exits 2, names both commits and prints the command that fetches the pin into that folder

  Scenario: [ED-11] a root without the bundles folder is refused (exceptional)
    Given a root without the bundles folder
    When a run starts
    Then it exits 2 and names the folder

  Scenario: [ED-12] the default checkout and pin are named when they are missing (exceptional)
    Given a root without a checkout and a run without --upstream and --pin
    When it starts
    Then the message names "ai-plans/upstream/effect-4.2.0" and the full pin 713030eef4e7151d84fde7cdd122917988b2bae9

  Scenario: [ED-13] [regression] no gate runs the report (valid)
    Given the workflows under .github, the root package.json and tools/project.json
    When they are read
    Then none of them names "export-drift"

  Scenario: [ED-14] the report reads the pinned commit, not the working tree (valid)
    Given a checkout at the pin where, after the commit, a tracked source gains an export, a tracked source loses one
    and an untracked source file is added
    When a run ends
    Then the report equals the report of the clean checkout

  Scenario: [ED-15] a missing blob is an error that names the file and is never fetched (exceptional)
    Given a checkout at the pin that is a partial clone, whose object store lacks the blob of one source file
    that its promisor remote still has
    When a run starts
    Then it exits 2 and names that file
    And the checkout still lacks the blob after the run, although a plain git read of it fetches it

  Scenario: [ED-16] star re-exports follow the rules of ES modules (valid)
    Given a leaf "a" with the exports "x", "y" and a default, and a leaf "b" with another "x"
    And a barrel "conflict" that stars "a" and "b"
    And a barrel "same" that stars "a" and a leaf "c" that re-exports "x" of "a"
    And a barrel "explicit" that stars "a" and "b" and declares its own "x"
    And a barrel "outer" that stars "conflict" and declares "z"
    And a barrel "nsmix" that stars a leaf with "export * as N" and a leaf that imports the namespace of the same
    module and exports it as "N"
    And a barrel "nsdiff" that stars the first of those leaves and a leaf with the namespace of another module as "N"
    When a run ends
    Then "conflict" has only "y", "same" has "x" and "y", "explicit" has "x" and "y" and "outer" has "y" and "z"
    And "nsmix" has only "N" and "nsdiff" has no name

  Scenario: [ED-17] a star of a package of the checkout resolves through its exports map (valid)
    Given packages of the checkout whose exports maps hold an exact key, pattern keys and a condition object,
    where the key "./feature/*" is listed before the key "./feature/*.js"
    When a run ends
    Then each star has the names of the module its specifier resolves to
    And the star of "fixture-shared/feature/item.js" has "narrow", not "broad"

  Scenario: [ED-17] a subpath that the exports map does not give is an error (exceptional)
    Given a star of a package of the checkout whose subpath the map does not export, maps to null,
    or maps to a file that is not in the tree
    When a run starts
    Then it exits 2 and names the module and the specifier

  Scenario: [ED-18] a star of a package outside the release marks its module (valid)
    Given a module whose only export is a star of "outside", no package of the checkout is named "outside",
    and a table for that module with one row
    When a run ends
    Then the module is listed under "modules that re-export a package outside the release"
    And it is not listed under "table modules the release lacks"
    And its row is not listed under "rows the release does not export"

  Scenario: [ED-19] a replacement ref cannot swap the pinned content (valid)
    Given a checkout at the pin with a replacement ref that swaps the blob of one source file for other exports
    When a run ends
    Then the report equals the report without the replacement ref

  Scenario: [ED-20] modules that star each other share their names (valid)
    Given "cycA" that stars "cycB" and declares "p", "cycB" that stars "cycA" and declares "q",
    and "top" that stars "cycB"
    When a run ends, and again with the two files of the cycle named so that the other one is read first
    Then each of the three modules has "p" and "q"

  Scenario: [ED-21] the command works through a linked folder (valid)
    Given a symbolic link to tools/scripts
    When "node <link>/export-drift.ts" runs with --root, --upstream and --pin
    Then it prints the same report as main with those arguments and exits 0

  Scenario: [ED-22] [regression] importing the report module runs nothing (valid)
    Given a Node process in eval mode, with the experimental warnings of Node off, whose first positional argument
    is a missing path
    When it imports tools/scripts/export-drift-report.ts
    Then the import succeeds, the process exits 0 and nothing is printed
