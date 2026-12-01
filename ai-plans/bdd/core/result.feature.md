Feature: core/result
  As an application author
  I want one plain Result type told apart by its `kind` field
  So that typed failures travel as ordinary data and can be printed, serialised and compared without surprises

  Governing rules: S-core-10, DL-62 (one result type with four kinds: ok, failure, defect, aborted; the two-shape `ok: true | false` result is gone), DL-46 (lost endings are the field `errors`).
  `ok` and `err` build only the two typed kinds; the defect and aborted kinds are produced by `run` and `settle` (runtime half in the run and outcome units).
  Imports under test: ok, err, Result, Ok, Err from the core package.

  @B-Result-coreother04-01 @upstream:Result.test.ts:19 @upstream:Result.test.ts:25
  Scenario: ok builds the success branch
    Given the value 42
    When I call ok(42)
    Then the result deep-equals { kind: 'ok', value: 42 }
    And its own keys are exactly ["kind", "value"]

  @B-Result-coreother04-01 @upstream:Result.test.ts:31
  Scenario: err builds the failure branch
    Given the string "e"
    When I call err("e")
    Then the result deep-equals { kind: 'failure', error: "e" }
    And its own keys are exactly ["kind", "error"] (no `errors` key when nothing was lost)

  @B-Result-coreother04-01
  Scenario: value and error are held by reference
    Given an object payload = { id: 7 } and an Error instance boom
    When I build ok(payload) and err(boom)
    Then ok(payload).value is the very same object as payload (Object.is)
    And err(boom).error is the very same object as boom

  @B-Result-coreother04-01
  Scenario: testing the kind narrows the branch at compile time
    Given a variable r of type Result<number, string>
    When the code reads r.value inside "if (r.kind === 'ok')" and r.error inside "if (r.kind === 'failure')"
    Then both reads compile with types number and string
    And reading r.value outside the narrowing is a type error
    # the spec checks this with assignment-style type assertions

  @B-Result-coreother04-02 @upstream:Result.test.ts:72 @upstream:Result.test.ts:76
  Scenario: ok(undefined) is the empty success
    When I call ok(undefined)
    Then the result deep-strict-equals { kind: 'ok', value: undefined }
    And "value" is an own key of the result

  @B-Result-coreother04-02 @upstream:Result.test.ts:82
  Scenario: err(undefined) is the empty failure
    When I call err(undefined)
    Then the result deep-strict-equals { kind: 'failure', error: undefined }

  @B-Result-coreother04-02
  Scenario: there is no separate none or void success
    Then the module exports no helper other than ok and err for building a Result
    And ok(0), ok(""), ok(null) and ok(false) each keep their falsy value in "value"

  @B-Result-coreother04-01 @B-Result-coreother04-02
  Scenario Outline: err accepts any value unchanged
    When I call err(<input>)
    Then the "error" field is identical (Object.is) to <input>

    Examples:
      | input                     |
      | "text"                    |
      | undefined                 |
      | null                      |
      | 0                         |
      | new Error("x")            |
      | a Tagged failure instance |

  @B-Result-coreother04-02
  Scenario: nested results are not flattened
    When I call ok(ok(1))
    Then the result deep-equals { kind: 'ok', value: { kind: 'ok', value: 1 } }
    And when I call ok(err("e")) the value is { kind: 'failure', error: "e" }

  @B-Result-coreother04-03 @B-Exit-coreconc02-01 @upstream:Exit.test.ts:6 @upstream:Result.test.ts:109
  Scenario: JSON form is exactly the two fields
    When I serialise ok(1) and err("boom") with JSON.stringify
    Then the texts are '{"kind":"ok","value":1}' and '{"kind":"failure","error":"boom"}'

  @B-Result-coreother04-03 @B-Exit-coreconc02-01 @upstream:Exit.test.ts:18 @upstream:Result.test.ts:114
  Scenario: inspect form shows only the two fields
    When I print ok(1) and err("boom") with node:util inspect
    Then the output of ok(1) equals the inspect output of the literal { kind: 'ok', value: 1 }
    And the output of err("boom") equals the inspect output of the literal { kind: 'failure', error: "boom" }

  @B-Result-coreother04-03 @B-Exit-coreconc02-01 @upstream:Result.test.ts:119
  Scenario: no hidden machinery on a Result
    Given r = ok(1)
    Then Object.getPrototypeOf(r) is Object.prototype
    And r has no "toJSON" property, own or inherited
    And r.toString is the default Object.prototype.toString and String(r) is "[object Object]"
    And Reflect.ownKeys(r) is exactly ["kind", "value"]
    And no Symbol-keyed property exists on r

  @B-Result-coreother04-03 @upstream:Result.test.ts:132 @upstream:Result.test.ts:138
  Scenario: equality is deep and structural
    Then isDeepStrictEqual(ok(1), ok(1)) is true
    And isDeepStrictEqual(ok(1), { kind: 'ok', value: 1 }) is true
    And isDeepStrictEqual(ok(1), ok(2)) is false
    And isDeepStrictEqual(ok(1), err(1)) is false
    And isDeepStrictEqual(ok(1), ok("1")) is false

  @B-Result-coreother04-03 @upstream:Result.test.ts:143
  Scenario: two results are distinct objects even when equal
    Then ok(1) is not the same object as ok(1)
    And a result built once and read twice keeps the same fields

  @B-Result-coreother04-03 @B-Exit-coreconc02-01
  Scenario: an Error inside err is printed as that Error, not wrapped
    Given boom = new Error("bad")
    When I serialise err(boom) with JSON.stringify
    Then the text is '{"kind":"failure","error":{}}' (an Error has no enumerable fields)
    And util.inspect(err(boom)) contains the message "bad"
    # shows the Result adds no rendering of its own around the payload

  @B-Result-coreother04-01 @DL-62
  Scenario: the builders make only the two typed kinds
    When I build ok(1) and err("e")
    Then their kinds are "ok" and "failure"
    And neither result has a "defect", "reason" or "errors" key
    # the defect and aborted kinds come from run and settle; runtime half lives in the run and outcome units

  @DL-62 @DL-46
  Scenario: the Result type has exactly four kinds read by kind
    Given a variable r of type Result<number, string>
    Then a switch over r.kind with the cases "ok", "failure", "defect" and "aborted" is exhaustive (the default branch has type never)
    And inside "defect" the field defect is unknown, inside "aborted" the field reason is unknown
    And inside "failure", "defect" and "aborted" the field errors has the type readonly unknown[] | undefined
    And the literals { kind: 'defect', defect: 1 } and { kind: 'aborted', reason: 'x', errors: ['e'] } are assignable to Result<number, string>
    And the old flag form { ok: true, value: 1 } is not assignable to Result<number, string>
    # the spec checks this with assignment-style type assertions
