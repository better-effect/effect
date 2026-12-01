@core @op-name @DL-50
Feature: core/op-name (compile time)
  As an application author
  I want the compiler to refuse an op that has no name
  So that every op is named where it is defined

  @DL-50 @SP-15
  Scenario: a named op compiles
    When I write op('loadUser') or op<Spec>('loadUser')
    Then both compile and build the same op type as before

  @DL-50 @invalid
  Scenario: an op without a name does not compile
    When I write op() or op<Spec>()
    Then the compiler reports an error on each call

  @DL-50 @invalid
  Scenario: the name must be a string
    When I write op(42) or op(undefined)
    Then the compiler reports an error on each call
