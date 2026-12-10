Feature: tools/scripts/module-state-report, the module state report (QG-04.2, owner decision Q24)

  `pnpm nx run tools:module-state` runs the rule `local/no-module-state` over our packages and lists every finding. It is a report: findings never make it fail, and `pnpm check` does not run it. The script takes `--root <folder>`, which defaults to the current folder.

  It lints every `.ts` file below the `src` folder of a package under `packages`, except spec files (`.spec.ts`), declaration files (`.d.ts`) and everything below a `test` folder.
  A finding is a message of `local/no-module-state` only. A message about anything else, such as a disable comment that names a rule the report does not load, or an unused disable comment, is not printed and not counted.
  It prints one line per finding as `<path>:<line>:<column> <messageId> <message>`, with the path relative to the root with `/` separators, sorted by path, then line, then column. Then it prints `<package>: <count>` for each package folder that has findings, sorted by name, and last `total: <count>`. It exits 0, with or without findings.
  When no file matches, or a file does not parse, it exits 2 and prints the reason on stderr, naming the pattern it searched or the file.

  Scenario: [MR-01] findings in two packages are listed and counted
    Given the fixture tree `tools/fixtures/module-state/findings`, with three findings in package `alpha`, two in `beta`, and a spec file, a file below `src/test` and a declaration file that would each be reported if linted
    And one line of `alpha` under a disable comment for the rule, and one under a disable comment for a rule the report does not load
    When the script runs from the workspace root with that folder as `--root`, and again in that folder without any argument
    Then each run exits 0 and prints exactly the five finding lines, then `alpha: 3`, `beta: 2` and `total: 5`
    And every finding message contains "Fix:"

  Scenario: [MR-02] a clean tree, with the root taken from the current folder
    Given the fixture tree `tools/fixtures/module-state/clean`, which holds a disable comment for the rule that silences nothing
    When the script runs in that folder without any argument, as the Nx target runs it in the workspace root
    Then it prints exactly `total: 0` and exits 0

  Scenario: [MR-03] a tree where nothing matches is not a clean run (exceptional)
    Given an empty temporary folder
    When the script runs with that folder as `--root`
    Then it exits 2 and stderr names the searched pattern

  Scenario: [MR-04] a file that does not parse is not a clean run (exceptional)
    Given a temporary tree with one package whose `src/broken.ts` does not parse
    When the script runs with that folder as `--root`
    Then it exits 2 and stderr names `broken.ts`

  Scenario: [MR-05] the report has an Nx target
    Given `tools/project.json`
    Then its target `module-state` runs `node tools/scripts/module-state-report.ts` without cache

  Scenario: [MR-06] [regression] the rule is on report only
    Given the `check` script of `package.json` and the root configs `.oxlintrc.json`, `eslint.config.ts` and `rslint.config.ts`
    Then the `check` script does not run `module-state`
    And no root config names `no-module-state`
