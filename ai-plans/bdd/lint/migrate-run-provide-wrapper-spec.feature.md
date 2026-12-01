Feature: the provide wrapper of migrate-run states its spec, and an enclosing op gains it (T-1372)
  As the migrate-run rule
  I want the `provide(op, await use(wire(map).deps))` wrapper to declare the errors and the deps left over
  So that the wrapper type-checks where it is nested in an op, and the op around it declares what the wrapper needs

  Scenario: a wrapper nested in an op with a spec states its spec and extends the enclosing spec
    Given `op<{ errors: ErrorOf<typeof first>; deps: Deps<typeof first> }>('main')(async ({ use }) => { ...; return await use(provide(ensure(key), { ...stripeLayer(key), ...secrets })); })` with `secrets` hinted as a factory map
    When the rule runs with --fix
    Then the wrapper is `op<{ errors: ErrorOf<ReturnType<typeof ensure>> | WireErrors<ReturnType<typeof stripeLayer>> | WireErrors<typeof secrets>; deps: Omit<Deps<ReturnType<typeof ensure>>, keyof ReturnType<typeof stripeLayer> | keyof typeof secrets> }>`
    And the enclosing spec gets the same errors after its own (`|`) and the same deps after its own (`&`)

  Scenario: an enclosing op without a spec gets one
    Given `op('main')(async ({ use }) => use(provide(job, { store: () => impl })))`
    When the rule runs with --fix
    Then the enclosing op becomes `op<{ errors: ErrorOf<typeof job>; deps: Omit<Deps<typeof job>, 'store'> }>('main')`

  Scenario: a missing spec member is added and a union deps type is kept whole
    Given an enclosing spec `{ errors: Refused }`, or `{ errors: Refused; deps: A | B }`, and `use(provide(job, flaky))` with a constant factory map `flaky`
    When the rule runs with --fix
    Then the spec becomes `{ deps: Omit<Deps<typeof job>, keyof typeof flaky>; errors: Refused | ErrorOf<typeof job> | WireErrors<typeof flaky> }`, or keeps `(A | B) & Omit<...>`

  Scenario: an entry the enclosing spec already holds is not written twice
    Given an enclosing spec `{ errors: ErrorOf<typeof job>; deps: Omit<Deps<typeof job>, keyof typeof flaky> }`
    When the rule runs with --fix
    Then only `WireErrors<typeof flaky>` is added to it

  Scenario: a wrapper at module level states errors and deps, a wrapper directly under run states errors only
    Given `export const r = provide(p, { store: () => impl })` and `await run(p, { store: () => impl })`
    When the rule runs with --fix
    Then the first wrapper is `op<{ errors: ErrorOf<typeof p>; deps: Omit<Deps<typeof p>, 'store'> }>`
    And the run wrapper is `op<{ errors: ErrorOf<typeof p> }>`

  Scenario: an enclosing spec that cannot see the types is left alone (invalid)
    Given an operand declared inside the enclosing op body, or an enclosing op whose spec is a named type
    When the rule runs with --fix
    Then the wrapper states its spec and the enclosing op is not changed

  Scenario: a wrapper whose types cannot be stated stays without a spec (exceptional)
    Given an operand without a type query (`jobs[0]`) or a factory map with a computed key
    When the rule runs with --fix
    Then the wrapper is written as before, without a spec, and the enclosing op is not changed

Unit tests are generated from this BDD description.
