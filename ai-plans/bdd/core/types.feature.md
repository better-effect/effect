# Phase 3 sweep (T-608, DL-27, CF-04): `run` never rejects and resolves the Result: `{ kind: 'ok', value }`, `{ kind: 'failure', error }`, `{ kind: 'defect', defect }` (original thrown object), `{ kind: 'aborted', reason }`, each with optional `errors`. Shorthand `ok(v)` / `err(e)` in a Then line about a run or settle result means the kind forms; since DL-62 asResult / allSettled data use the same kind forms (only `ok` and `failure` there).
Feature: core/types
  As a library user
  I want the type-only surface of the core package to infer the right shapes
  So that op contracts are checked at compile time and no "any" is needed anywhere

  Governing rules: S-core-02, S-core-21, D-36 (no brand), core-A10 (AnyOp spelled with unknown and never).
  No ledger rows: scenarios are tagged by type name. Every scenario is a compile-time check; the spec
  expresses it with assignment-style type assertions plus a tiny runtime smoke where noted.
  Notation: Db = { query(sql: string): string }, NotFound and Denied = NamedError failure classes with tags "NotFound" and "Denied".

  @types:ValueOf @types:ErrorOf @types:Deps @S-core-02
  Scenario: the three parameters of an op can be extracted
    Given an op typed Op<number, NotFound | Denied, { db: Db }>
    Then ValueOf of it is number
    And ErrorOf of it is NotFound | Denied
    And Deps of it is { db: Db }

  @types:ValueOf @types:ErrorOf @types:Deps
  Scenario: an op without declared failures or deps
    Given an op built by op()(async () => "x")
    Then ValueOf is string, ErrorOf is never and Deps is {}

  @types:SpecErrors @types:SpecDeps
  Scenario: an empty spec declares nothing
    Then SpecErrors of {} is never
    And SpecDeps of {} is {}
    And SpecErrors of { errors: NotFound } is NotFound
    And SpecDeps of { deps: { db: Db } } is { db: Db }

  @types:SpecErrors @types:SpecDeps
  Scenario: a spec naming only one half
    Then SpecErrors of { deps: { db: Db } } is never
    And SpecDeps of { errors: NotFound } is {}

  @types:RunArgs @D-36
  Scenario: deps are optional when none are required
    Then RunArgs of {} is [deps?: {}, ctx?: RunContext]
    And a call run(opWithoutDeps) compiles

  @types:RunArgs @D-36
  Scenario: deps are required when the op needs some
    Then RunArgs of { db: Db } is [deps: { db: Db }, ctx?: RunContext]
    And run(opNeedingDb) with no deps argument is a type error
    And run(opNeedingDb, {}) is a type error because "db" is missing
    And run(opNeedingDb, { db, extra: 1 }) compiles because extra keys are allowed

  @types:Intersect
  Scenario: a union becomes an intersection
    Then Intersect of ({ a: 1 } | { b: 2 }) is { a: 1 } & { b: 2 }
    And Intersect of never is unknown
    # edge: nothing to intersect, no deps required

  @types:AnyOp @D-36 @core-A10
  Scenario: AnyOp accepts every op
    Given AnyOp = Op<unknown, unknown, never>
    Then an Op<number, NotFound, { db: Db }> is assignable to AnyOp
    And an Op<string> with no deps is assignable to AnyOp
    And ValueOf<AnyOp> is unknown and ErrorOf<AnyOp> is unknown

  @types:AnyOp
  Scenario: no "any" in the public type text
    When the spec searches the type-surface source for the word "any" used as a type
    Then there is no match
    # RED-SPEC reads the declaration file and checks the regex for ": any", "<any", "any[]", "as any"

  @types:Op @D-36
  Scenario: a hand-written function is an op
    Given the function (deps: { n: number }, ctx?: RunContext) => Promise.resolve(ok(deps.n + 1))
    Then it is assignable to Op<number, never, { n: number }>
    And run(thatFunction, { n: 1 }) resolves to { kind: 'ok', value: 2 } at run time

  @types:Op
  Scenario: an op has no brand
    Then a plain async function of the same call shape and an op built with op() have identical type text
    And two structurally equal Op types from different declarations are mutually assignable

  @types:Result @S-core-21 @D-29
  Scenario: Result narrows on kind
    Given o of type Result<number, NotFound>
    Then inside "o.kind === 'ok'" the field value is number
    And inside "o.kind === 'failure'" the field error is NotFound
    And inside "o.kind === 'defect'" the field defect is unknown (DL-62)
    And inside "o.kind === 'aborted'" the field reason is unknown

  @types:Result
  Scenario: fields exist only on their own kind
    Given o of type Result<number, NotFound> narrowed to kind "failure"
    Then reading o.value is a type error
    And reading o.defect is a type error; the field belongs to the defect kind
    And reading o.reason is a type error

  @types:Result @D-04
  Scenario: only losing kinds carry errors
    Then the "ok" branch has no "errors" field
    And the "failure", "defect" and "aborted" branches have an optional readonly errors array of unknown

  @types:Result @S-core-21
  Scenario: Result uses kind and never _tag
    Then "_tag" is not a key of any Result branch
    And an exhaustive switch over o.kind ending in "const never: never = o" compiles

  @types:TagOf
  Scenario: tag literals are collected from a failure union
    Then TagOf of (NotFound | Denied) is "NotFound" | "Denied"
    And TagOf of (NotFound | Error) is string, because a plain Error has name string
    And TagOf of never is never

  @types:Handlers @types:UnknownTags
  Scenario: unknown handler keys are named
    Given E = NotFound | Denied
    Then UnknownTags of E and { NotFound: fn } is []
    And UnknownTags of E and { Nope: fn } is a one-element tuple whose element is "Nope"
    And UnknownTags of E and { NotFound: fn, Nope: fn } names only "Nope"

  @types:HandlerReturn
  Scenario: handler results are unioned
    Given handlers { A: (e) => 1, B: (e) => "s" }
    Then HandlerReturn of them is 1 | "s" widened to number | string by the callbacks' return types

  @types:Recovered
  Scenario: handled tags leave the failure union
    Given op o of type Op<number, NotFound | Denied, { db: Db }> and handlers { NotFound: () => 0 }
    Then Recovered<typeof o, typeof handlers> is Op<number, Denied, { db: Db }>

  @types:Recovered
  Scenario: handling every tag leaves no failures
    Given handlers for both "NotFound" and "Denied" that return numbers
    Then the failure parameter of Recovered is never

  @types:Recovered
  Scenario: a handler that returns an op adds its failures and deps
    Given a handler returning an Op<string, Offline, { net: Net }>
    Then Recovered adds Offline to the failures, string to the value and { net: Net } to the deps

  @types:ReturnedValue @types:ReturnedError @types:ReturnedDeps
  Scenario: what a callback returned is read as value or op
    Then ReturnedValue of an Op<number, NotFound, { db: Db }> is number
    And ReturnedValue of Promise<string> is string
    And ReturnedValue of the plain value 5 is 5 (number literal kept)
    And ReturnedError of that op is NotFound and ReturnedError of Promise<string> is never
    And ReturnedDeps of that op is { db: Db }

  @types:ReturnedError @types:ReturnedDeps
  Scenario: plain values introduce nothing
    Then ReturnedError of 5 is never
    And ReturnedDeps of 5 is {}
    And ReturnedDeps of a union of two ops is the intersection of their deps

  @types:MemberOf @types:ValuesOf @types:ResultsOf @types:DepsOfAll
  Scenario: a tuple of ops
    Given T = readonly [Op<number, NotFound, { db: Db }>, Op<string, Denied, { net: Net }>]
    Then MemberOf<T> is the union of the two op types
    And ValuesOf<T> is [number, string]
    And ResultsOf<T> is [Result<number, NotFound>, Result<string, Denied>]
    And DepsOfAll<T> is { db: Db } & { net: Net }

  @types:MemberOf @types:ValuesOf @types:ResultsOf @types:DepsOfAll
  Scenario: a record of ops
    Given T = { a: Op<number>, b: Op<string, Denied> }
    Then ValuesOf<T> is { a: number, b: string }
    And ResultsOf<T> is { a: Result<number, never>, b: Result<string, Denied> }
    And MemberOf<T> is Op<number> | Op<string, Denied>
    And the mapped types drop readonly modifiers of the input

  @types:ValuesOf @types:DepsOfAll
  Scenario: an empty tuple
    Then ValuesOf of the empty tuple is the empty tuple
    And DepsOfAll of the empty tuple is unknown

  @types:Clock @types:RunContext @D-11 @D-09
  Scenario: every context field is optional
    Then {} is assignable to RunContext
    And { signal, clock, random } with a Clock lacking monotonic is assignable
    And Clock.monotonic is optional while now and sleep are required
    And Clock.sleep takes (ms, options?: SleepOptions) with the signal inside the options (DL-25, V-01); a clock with the positional (ms, signal?) form is not assignable

  @types:RunContext @Q-API-core-02
  Scenario: RunContext is open to declaration merging
    Given an interface merge adding the field "span" to RunContext
    Then { span: 1 } is assignable to RunContext
    And the merged context still accepts {}
    # type-level only; the runtime part (unknown fields reach sub-ops) is in the op unit

  @types:OpContext @Q-API-core-07 @D-30
  Scenario: use only accepts ops whose failures and deps fit
    Given a body of an op declared with errors NotFound and deps { db: Db }
    Then use(subWithNotFound) compiles
    And use(subWithDenied) is a type error because Denied is not declared
    And use(subNeedingNet) is a type error because net is not in the deps
    And use(settledResult) with a plain Result object is a type error

  @types:OpContext @D-30
  Scenario: fail needs declared errors
    Given a body of op() with no type argument
    Then the type of its fail parameter's argument is never
    And a body with spec { errors: NotFound } accepts fail(new NotFound(...)) and rejects fail("text")

  @types:SleepOptions @Q-B-coreconc05-01
  Scenario: sleep options allow a null signal
    Then { signal: null } and { signal: someSignal } and {} are assignable to SleepOptions
    And { signal: undefined } is assignable

  @types:Scope @types:Task @types:SpawnOptions @D-38
  Scenario: scope handle and task shapes
    Then Task<number, NotFound>.done is Promise<Result<number, NotFound>>
    And Task.abort accepts an optional reason and returns void
    And Scope.size is a readonly number and Scope.signal is an AbortSignal
    And SpawnOptions has optional key (PropertyKey) and optional signal (AbortSignal)
    And Scope.abort resolves to Promise<void>

  @types:Resource @types:ResourceOptions @D-39
  Scenario: a resource is async-disposable
    Then Resource<number> has a readonly value of type number
    And Resource<number> is assignable to AsyncDisposable
    And ResourceOptions.releaseDeadline is an optional number

  @types:NamedError @types:NamedErrorConstructor @S-core-18
  Scenario: tagged constructor argument rules
    Given a class declared with NamedError("A")<{ n: number }>
    Then its constructor requires one argument of that fields type
    And a class declared with NamedError("B") and no type argument has a constructor with no required argument
    And an instance of A has a literal name "A", a name of type "A" and a readonly n

  @types:NamedError @S-core-18
  Scenario: fields are read-only at compile time
    Given an instance a of class A
    Then assigning a.n = 2 is a type error
    And assigning a.name = "x" is a type error
