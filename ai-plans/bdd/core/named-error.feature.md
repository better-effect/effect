Feature: core/named-error
  As an application author
  I want typed failures to be real Errors with a literal tag and read-only fields
  So that they can be thrown, logged, matched by tag and sent over the wire

  Governing rules: S-core-18, S-core-19, S-core-20, S-core-21; D-24 (wire form), D-29 (failures only),
  D-35 (no metadata), D-61 (stack captured), D-03 (Timeout is typed), DL-123 (the factory is named NamedError;
  Timeout keeps its name until T-1521).
  Fixtures used below:
    class NotFound extends NamedError('NotFound')<{ resource: string }> {}
    class Denied   extends NamedError('Denied')<{ resource: string }> {}
    class Boom     extends NamedError('Boom') {}
    class Described extends NamedError('Described')<{ message: string; code: number }> {}

  @B-Data-coreother02-01 @upstream:Data.test.ts:218
  Scenario: a tagged failure is an Error with its tag and fields
    When I build new NotFound({ resource: "/users" })
    Then it is an instance of Error and of NotFound
    And its name is "NotFound" and it has no _tag property
    And its resource is "/users"

  @B-Data-coreother02-01 @B-Data-coreother02-02
  Scenario: the message defaults to the tag
    When I build new NotFound({ resource: "/users" })
    Then its message is "NotFound"

  @B-Data-coreother02-02 @upstream:Data.test.ts:242
  Scenario: a message field becomes the Error message
    When I build new Described({ message: "gone", code: 404 })
    Then its message is "gone" and its code is 404
    And String(error) starts with "Described: gone"

  @B-Data-coreother02-02 @D-61 @Q-B-coreother02-04
  Scenario: the stack is captured at construction
    When I build new NotFound({ resource: "/a" })
    Then its stack is a non-empty string
    And the first line of the stack starts with "NotFound"
    And a stack line mentions the file that constructed it

  @B-Data-coreother02-02 @upstream:Data.test.ts:226
  Scenario: a class without fields is constructed with no argument
    When I build new Boom()
    Then it is an instance of Error with name "Boom" and message "Boom"
    And its own enumerable keys are empty

  @B-Data-coreother02-04
  Scenario: two tag factories make distinct base classes
    Given the calls NamedError("A") twice
    Then the two returned constructors are different objects
    And a class extending one is not an instance of the class extending the other

  @B-Data-coreother02-04 @upstream:Data.test.ts:255
  Scenario: equal fields with different tags are told apart
    Given a = new NotFound({ resource: "x" }) and b = new Denied({ resource: "x" })
    Then a.name differs from b.name
    And a instanceof NotFound is true and a instanceof Denied is false
    And b instanceof NotFound is false

  @B-Data-coreother02-04
  Scenario: there is no built-in structural equality
    Given two instances new NotFound({ resource: "x" }) built separately
    Then they are not the same object
    And the comparison by name and resource is true
    And no "equals" or "hash" method exists on either

  @B-Data-coreother02-04 @D-29 @D-35
  Scenario: no policy metadata on a failure
    Given new NotFound({ resource: "x" })
    Then it has no own or inherited property named "kind", "exitCode", "level" or "retryable"

  @B-Data-coreother02-06 @S-core-19 @upstream:Data.test.ts:48
  Scenario: only own enumerable keys are copied, strings and symbols alike
    Given the symbol marker and a fields object { resource: "r", extra: 3, [marker]: "m" }
    And a non-enumerable property "hidden" = 1 added with defineProperty
    When I build a NotFound from that object
    Then error.resource is "r", error.extra is 3 and error[marker] is "m"
    And "hidden" is not an own property of the error
    And Object.keys(error) equals ["resource", "extra"]
    And Reflect.ownKeys(error) contains marker

  @B-Data-coreother02-06 @S-core-19 @upstream:Data.test.ts:60
  Scenario: an own __proto__ key is data
    Given a fields object parsed from the text '{"resource":"r","__proto__":{"polluted":true}}'
    When I build a NotFound from it
    Then Object.getPrototypeOf(error) is NotFound.prototype
    And the own property descriptor "__proto__" holds the parsed inner object as its value
    And error.polluted is undefined
    And Object.prototype.polluted is undefined

  @B-Data-coreother02-06
  Scenario: the same safety applies when the key is made with defineProperty
    Given a fields object whose own enumerable "__proto__" is defined with Object.defineProperty and value { x: 1 }
    When I build a Boom-like class instance from it
    Then the prototype is unchanged and the own "__proto__" data property exists

  @B-Data-coreother02-06
  Scenario: inherited keys of the fields object are ignored
    Given a fields object created from a prototype that holds "inherited" = 1 and an own "resource" = "r"
    When I build a NotFound from it
    Then error.inherited is undefined and error.resource is "r"

  @B-Data-coreother02-06
  Scenario: the fields object is neither retained nor mutated
    Given a fields object f = { resource: "r" }
    When I build an error from f and afterwards set f.resource = "changed"
    Then error.resource is still "r"
    And f has no new keys and was not frozen

  @B-Data-coreother02-01 @S-core-18
  Scenario: fields are read-only at run time
    Given error = new NotFound({ resource: "r" }) in strict mode code
    When I assign error.resource = "z"
    Then a TypeError is thrown and error.resource is still "r"
    And assigning error.name throws a TypeError as well

  @B-Data-coreother02-01 @core-A12
  Scenario: name is non-enumerable prototype data
    Given error = new NotFound({ resource: "r" })
    Then Object.keys(error) is ["resource"]
    And "name" and "_tag" are not own properties of error
    And the descriptor of "name" on NotFound.prototype (or its NamedError base) is a non-enumerable data property

  @B-Data-coreother02-05 @D-24 @S-core-20 @upstream:Data.test.ts:273
  Scenario: wire form is tag plus fields
    Given error = new NotFound({ resource: "/users" })
    When I call JSON.stringify(error)
    Then the parsed text deep-equals { name: "NotFound", resource: "/users" }
    And the text contains no "stack" and no "message"
    # Re-based: the ledger row says message is always present; D-24 says only when declared.

  @B-Data-coreother02-05 @D-24
  Scenario: message appears on the wire only when it is a declared field
    Given error = new Described({ message: "gone", code: 404 })
    Then JSON.parse(JSON.stringify(error)) deep-equals { name: "Described", message: "gone", code: 404 }
    And for a class without a message field the wire form has no "message" key although error.message is the tag

  @B-Data-coreother02-05 @D-24
  Scenario: cause appears on the wire only when it is a declared field
    Given class Wrapped extends NamedError('Wrapped')<{ cause: string }> {} and Boom
    Then the wire form of new Wrapped({ cause: "c" }) deep-equals { name: "Wrapped", cause: "c" }
    And the wire form of new Boom() deep-equals { name: "Boom" }

  @B-Data-coreother02-05 @upstream:Data.test.ts:280
  Scenario: toJSON returns the same object that JSON.stringify prints
    Given error = new NotFound({ resource: "x" })
    Then error.toJSON() deep-equals { name: "NotFound", resource: "x" }
    And toJSON is a method on the prototype, not an own property

  @B-Data-coreother02-05 @D-24
  Scenario: a failure can be rebuilt from its wire form
    Given the parsed wire object { name: "NotFound", resource: "/users" }
    When a hand-written validator strips "name" and calls new NotFound with the rest
    Then the rebuilt error has the same name and resource as the original

  @B-Data-coreother02-05 @D-24
  Scenario: wire form from a failure with a symbol field
    Given a failure built from { resource: "r", [marker]: "m" }
    Then JSON.stringify drops the symbol key and keeps name and resource

  @B-Effect-coreconc01-52 @D-03 @Q-C08-01 @upstream:Effect.test.ts:2419
  Scenario: Timeout names its duration
    When I build new Timeout({ ms: 1500 })
    Then it is an instance of Error
    And its name is "Timeout" and its ms is 1500
    And its message contains "1500 ms" (for example "timed out after 1500 ms")

  @B-Effect-coreconc01-52 @D-03 @D-24
  Scenario: Timeout wire form
    Given t = new Timeout({ ms: 1500 })
    Then t.toJSON() deep-equals { name: "Timeout", ms: 1500 }
    And JSON.stringify(t) is '{"name":"Timeout","ms":1500}'

  @B-Effect-coreconc01-52 @D-03
  Scenario: Timeout is recognised by tag and by class
    Given t = new Timeout({ ms: 10 })
    Then t instanceof Timeout is true and t instanceof Error is true
    And t has a non-empty stack that starts with "Timeout"
    And t.ms is read-only (assignment throws a TypeError in strict code)

  @B-Effect-coreconc01-52 @D-03
  Scenario Outline: Timeout message follows the configured duration
    When I build new Timeout({ ms: <ms> })
    Then its message contains "<text>"

    Examples:
      | ms  | text   |
      | 0   | 0 ms   |
      | 1   | 1 ms   |
      | 250 | 250 ms |

  @DL-58 @PC-118 @DV-35
  Scenario: a tagged failure has no _tag property
    Given error = new NotFound({ resource: "r" })
    Then "_tag" is not a property of error, of NotFound.prototype or of its NamedError base
    And the discriminant is read from error.name only

  @DL-58 @PC-118
  Scenario: the name cannot be reassigned
    Given error = new NotFound({ resource: "r" })
    When I assign error.name = "other" in strict mode code
    Then a TypeError is thrown and error.name is still "NotFound"

  @DL-58 @DV-35
  Scenario: a fields object that declares name cannot construct
    Given class Bad extends NamedError('Bad')<{ name: string }> {}
    Then new Bad({ name: "x" }) is a compile error (the constructor argument has the type never)
    And the same holds for a fields type whose name is optional

  @DL-58 @PC-118
  Scenario: a name key forced in through a cast does not replace the tag
    Given a fields object { resource: "r", name: "forged" } passed through a type cast
    When I build a NotFound from it
    Then error.name is still "NotFound"
    And Object.keys(error) equals ["resource"]
    And the wire form deep-equals { name: "NotFound", resource: "r" }

  @DL-58
  Scenario: a message given with the name stays the message
    Given class Described is built with { message: "gone", code: 404 }
    Then error.name is "Described" and error.message is "gone"

  @DL-123
  Scenario: the factory is exported as NamedError and the old name is gone
    When I read the runtime exports of the core package
    Then NamedError is a function
    And there is no export called Tagged
    And there is no export called TaggedError or TaggedConstructor

  @DL-123
  Scenario: the factory called with a name returns a constructor whose instances carry that name
    Given class Gone extends NamedError('Gone')<{ id: string }> {}
    When I build new Gone({ id: "7" })
    Then its name is "Gone" and its id is "7"
    And its wire form deep-equals { name: "Gone", id: "7" }

  @DL-123
  Scenario: the instance type is NamedError of the tag
    Given class Gone extends NamedError('Gone') {}
    Then a value of type NamedError<'Gone'> accepts new Gone()
    And its name has the literal type 'Gone'

  @DL-123
  Scenario: the duration failure keeps its current name in this change
    Then Timeout is still exported from the core package with the name "Timeout"
    And no export called TimeoutError exists yet (the rename is T-1521)
