Feature: codemod leaves project files that do not use Effect alone, even when tsconfig does not cover them (T-1281, e2e re-run #9)
  As the migration CLI
  I want a root bundler or test config that tsconfig leaves out to be passed over when it has nothing to migrate
  So that upgrade does not die with exit 7 on a parse error of a file the codemod had no business reading

  Background:
    Given a real project whose tsconfig includes only src
    And src/app.ts imports effect and uses a migratable call
    And rslib.config.ts sits at the project root, outside the tsconfig include

  @T-1281
  Scenario: a root config without Effect imports is never parsed and stays byte for byte
    Given rslib.config.ts imports only from @rslib/core
    When the codemod runs over src/app.ts and rslib.config.ts
    Then there are no errors
    And src/app.ts is migrated
    And rslib.config.ts is unchanged

  @T-1281
  Scenario: an Effect-importing file outside tsconfig is still reported, not silently skipped
    Given extra.config.ts at the root imports from effect
    When the codemod runs over src/app.ts and extra.config.ts
    Then the errors name extra.config.ts

  @T-1281
  Scenario: a file that does not exist is reported while the config is still passed over
    Given the file list names rslib.config.ts and missing.config.ts, and missing.config.ts is absent
    When the codemod runs
    Then the errors name only missing.config.ts

  @T-1281
  Scenario: a file that cannot be read is passed over without a crash
    Given the file system fails to read rslib.config.ts
    When the codemod runs over src/app.ts and rslib.config.ts
    Then nothing is thrown
    And src/app.ts is migrated
