@cli @EA-03 @Q18
Feature: tsc runs through one helper that returns the process result and its diagnostics
  As a maintainer of the CLI
  I want the repair step and the airlock check to call the compiler in one way
  So that its arguments and the reading of its output exist once

  `runTsc(project, ports)` of `packages/cli/src/repair.ts`:
  1. finds the compiler command for the project folder;
  2. runs it once through the `exec` port in the project folder, with the arguments `--noEmit --pretty false -p <tsconfig of the project>` at the end;
  3. resolves with the result of the process and the diagnostics parsed from its standard output and standard error.
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [RT-01] a type error comes back as a diagnostic (valid)
    Given an `exec` port that answers with code 2, the standard output `src/a.ts(3,7): error TS2322: Type of x is wrong.` and no standard error
    When `runTsc` runs for the project folder `/p` with the tsconfig `tsconfig.json`
    Then the port is called once, in `/p`, with the arguments ending in `--noEmit`, `--pretty`, `false`, `-p` and `tsconfig.json`
    And the result holds the answer of the port and one diagnostic: file `src/a.ts`, line 3, column 7, code 2322, message `Type of x is wrong.`

  Scenario: [RT-02] a failure without a diagnostic is returned, not thrown (invalid)
    Given an `exec` port that answers with code 1, no standard output and the standard error `error: cannot find tsconfig`
    When `runTsc` runs
    Then it resolves with that answer and no diagnostic, because the caller decides what it means

  Scenario: [RT-03] a compiler that cannot be started rejects (exceptional)
    Given an `exec` port whose run rejects with the error `spawn tsc ENOENT`
    When `runTsc` runs
    Then it rejects with that same error
