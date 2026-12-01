Feature: core/op-name
  As an application author
  I want to give an op its name where I define it, op<Spec>('loadUser')(body)
  So that the name is the function's own name and shows up in stack frames, spans and lists of live ops

  Governing rules: DL-50 (name at definition), DV-37, SP-15. The name argument is required (T-1105); leaving it out
  is a compile error, see typetest-op-name.ts. Naming never changes how an op runs. Reading the name is plain `Function.name`.
  Fixtures: class NotFound extends NamedError('NotFound') {}; type Spec = { errors: NotFound }.

  @DL-50 @DV-37 @SP-15
  Scenario: a named op carries its name
    Given the builder op('loadUser')
    When I pass it an async body
    Then the returned op has name "loadUser"

  @DL-50 @SP-15
  Scenario: the given name wins over the body function's own name
    Given op('loadUser') and a body declared as async function fetchRow
    Then the returned op has name "loadUser"

  @DL-50 @SP-15
  Scenario: one named builder names every op it builds
    Given const build = op('loadUser')
    When I build two ops from two different bodies
    Then both have name "loadUser" and they are two different values

  @DL-50 @SP-15
  Scenario: the name is also accepted together with a spec type
    Given op<Spec>('loadUser')
    Then the returned op has name "loadUser" and its type is the same as the one op<Spec>('other') builds

  @DL-50 @SP-15
  Scenario: naming does not change behaviour
    Given op<Spec>('loadUser') with a body that returns 1, and another that fails with NotFound
    When I run each
    Then the first resolves ok with 1 and the second resolves a failure carrying the NotFound

  @DL-50 @invalid
  Scenario: an empty name is rejected where the op is defined
    When I call op('')
    Then it throws a RangeError at that call
    And no body has been run

  @DL-50 @SP-15 @exceptional
  Scenario: the name shows in a defect stack frame
    Given op('loadUser') and a body that awaits once and then throws an Error
    When I run the op
    Then the outcome is a defect whose stack mentions "loadUser"
