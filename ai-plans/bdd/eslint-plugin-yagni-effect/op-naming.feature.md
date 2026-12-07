Feature: kit/op-naming (packages/lint, src/kit/op-naming.ts)
  As an author of a migrate rule
  I want every fixer to write the op in its final SP-15 form, op<Spec>('name')(async (ctx) => ...)
  So that the name sits where the op is defined, is a plain string, and no body function has to be renamed or rewritten

  Governing rules: SP-15, DL-50, DV-37, T-18 (section 9), CK-13. The name order, first match wins: the string of a
  traced helper (Effect.fn('x')), the string of a span wrapper around the whole body (withSpan('x')), the binding the op
  is initialised to, the const holding the arrow function whose body is the op, the property key the op is the value of,
  and finally `<fileStem>_L<line>`. The shared helper lives in src/kit/op-naming.ts (moved out of migrate-combinators).

  @SP-15 @DL-50
  Scenario: the name goes into the builder call and the body stays an arrow
    Given the text op()(async ({ use }) => use(fetchRow))
    When the name "load" is written into it
    Then the text is op('load')(async ({ use }) => use(fetchRow))

  @SP-15 @DL-50
  Scenario: a spec type argument is kept
    Given the text op<{ errors: Gone }>()(async ({ fail }) => fail(new Gone()))
    When the name "gone" is written into it
    Then the text is op<{ errors: Gone }>('gone')(async ({ fail }) => fail(new Gone()))

  @SP-15 @DL-50
  Scenario: a block body is left exactly as it was
    Given an op text whose body is a block with two statements
    When a name is written into it
    Then only the empty argument list of op changes

  @SP-15 @DL-50
  Scenario: a body that uses this keeps its arrow and is named like any other
    Given the text op()(async () => this.value)
    When the name "t" is written into it
    Then the text is op('t')(async () => this.value)

  @SP-15 @DL-50
  Scenario: a derived name that the body already mentions gets the suffix Op
    Given the text op()(async () => t.read()) and the derived name "t"
    When the name is written into it
    Then the text is op('tOp')(async () => t.read())

  @SP-15 @DL-50
  Scenario: a traced-helper string is written as it is
    Given the text op()(async () => charge()) and the traced string "charge"
    When it is written verbatim
    Then the text is op('charge')(async () => charge()), with no suffix and no change of characters

  @SP-15 @DL-50 @invalid
  Scenario: quotes, backslashes and line breaks in a name are escaped
    Given the name it's a "b\c"
    When it is written into an op text
    Then the argument is a valid single-quoted string literal that reads back as the same name

  @SP-15 @DL-50 @invalid
  Scenario: a text that has no op head, or an empty name, is returned unchanged
    Given the text "run(x)" or the name ""
    When the name is written
    Then the text is returned unchanged

  @SP-15 @DL-50 @exceptional
  Scenario: a second op inside the body is not renamed
    Given an op text that already contains an unnamed op in its body
    When a name is written into it
    Then only the outer op is named

  @SP-15 @DL-50
  Scenario: the binding names an op that is a const initialiser
    Given const load = <call>
    Then the name is "load"

  @SP-15 @DL-50
  Scenario: the const that holds an arrow function whose body is the op names it
    Given const make = (n) => <call>
    Then the name is "make"

  @SP-15 @DL-50
  Scenario: the key of a property names an op that is its value
    Given { run: <call> }
    Then the name is "run", and a computed key gives no name

  @SP-15 @DL-50
  Scenario: a span wrapper around the whole body gives the name
    Given <call>.pipe(Effect.withSpan('jobs.run')) or Effect.withSpan(<call>, 'jobs.run')
    Then the name is "jobs.run", and it wins over the binding

  @SP-15 @DL-50 @invalid
  Scenario: a span wrapper whose name is not a string literal, or an empty one, gives no name
    Given Effect.withSpan(name) or Effect.withSpan('')
    Then the name falls through to the binding

  @SP-15 @DL-50
  Scenario: without any of these the name is the file stem and the line
    Given the file src/my-file.ts and a call on line 7
    Then the name is "my_file_L7"

  @SP-15 @DL-50 @exceptional
  Scenario: a file stem that starts with a digit or has other characters stays a usable name
    Given the file 2fa.test.ts and a call on line 3
    Then the name is "_2fa_test_L3"

  @SP-15 @DL-50
  Scenario: Effect.fn('x') is migrated to an op named with the string as written
    Given Effect.fn('cli.verify')(function* (n) { return n; })
    When migrate-gen runs
    Then the op is named 'cli.verify' and the parameters move to an outer arrow function

  @SP-15 @DL-50
  Scenario: a span wrapper around Effect.gen names the migrated op
    Given Effect.gen(function* () { return 1; }).pipe(Effect.withSpan('jobs.run'))
    When migrate-gen runs
    Then the call is op('jobs.run')(async () => { return 1; }) and the wrapper is left for the pipe rule

  @SP-15 @DL-50 @idempotent
  Scenario: fixed code is not fixed again
    Given the output of any migrate rule
    When the rule runs again
    Then it reports nothing and changes nothing
