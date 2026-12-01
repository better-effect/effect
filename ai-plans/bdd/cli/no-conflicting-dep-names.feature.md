Feature: consistent dep names (one dep name, one type per package)
  As a developer who wires ops with one `wire` map per package
  I want `better-effect check` to flag a dep name that is declared with two different types
  So that a name like `db` can be trusted to mean one thing, and one map can serve every op

  Background:
    Given a project in a temp directory with real files and a tsconfig that includes every .ts file
    And the step reads the op specs (`op<{ deps: { name: Type } }>()`) of every source file of the compiler program
    And the table dep name to declared types is kept per package, the folder of the nearest package.json (Q-LT-26)
    And the finding id is `@better-effect/no-conflicting-dep-names`

  @DL-47 @G3-CC-03 @G8-EA-08 @SP-56
  Scenario: the same name with two types in one package is one finding with both places
    Given src/a.ts declares an op with dep `db` of type `{ query(sql: string): number }`
    And src/b.ts declares an op with dep `db` of type `{ find(id: string): string }`
    When the step runs
    Then there is one finding for the name `db`
    And its message names both files and both lines and both types
    And the check around it exits 1

  @DL-47 @SP-56
  Scenario: three ops with two distinct types still give one finding for the name
    Given two ops declare `db` with one type and a third op declares `db` with another
    When the step runs
    Then there is one finding for `db` and its message names every place

  @DL-47 @SP-56
  Scenario: the same name with the same type is silent
    Given two ops in different files declare `db` with the same written type
    When the step runs
    Then there are no findings

  @DL-47 @SP-56
  Scenario: a type written through an alias equals the same type written inline
    Given `type Db = { query(sql: string): number }` and one op declaring `db: Db`
    And another op declaring `db: { query(sql: string): number }`
    When the step runs
    Then there are no findings

  @DL-47 @SP-56
  Scenario: different names with different types are silent
    Given one op declares `db` and another declares `cache` with other types
    When the step runs
    Then there are no findings

  @DL-47 @SP-56 @Q-LT-26
  Scenario: two packages may own the same name with different types
    Given packages/a and packages/b each have a package.json
    And each declares an op with dep `db` of a different type
    When the step runs
    Then there are no findings

  @DL-47 @SP-56 @Q-LT-26
  Scenario: a conflict inside one nested package is found and the other package is not mixed in
    Given packages/a has two ops with conflicting `db` types and packages/b has one `db` of a third type
    When the step runs
    Then there is one finding and both of its places are in packages/a

  @DL-47 @SP-56
  Scenario: a spec written as a named type is read too
    Given `type Spec = { deps: { db: A } }` used as `op<Spec>()` and another op declaring `db` as B
    When the step runs
    Then there is one finding for `db`

  @DL-47 @SP-56
  Scenario: a type that does not resolve is skipped
    Given an op declares `db` of a type imported from a module that does not exist
    And another op declares `db` of a real type
    When the step runs
    Then there are no findings and nothing throws

  @DL-47 @SP-56
  Scenario: ops without deps or without a literal spec are ignored
    Given an op with `op<{ errors: never }>()` and an op with no type argument
    When the step runs
    Then there are no findings

  @DL-47 @SP-56
  Scenario: declaration files and node_modules are not read
    Given a .d.ts file and a file under node_modules that declare conflicting `db` ops
    When the step runs
    Then there are no findings

  @DL-47 @SP-56
  Scenario: a project without a tsconfig has nothing to analyse
    Given a project folder with sources and no tsconfig.json
    When the step runs
    Then there are no findings and nothing throws

  @DL-47 @SP-56
  Scenario: a source file with a syntax error does not stop the step
    Given one file cannot be parsed and two other files conflict on `db`
    When the step runs
    Then the conflict is still reported
