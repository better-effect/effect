Feature: migrate-services drops the type parameters a removed layer type leaves unread (T-1391)
  As the migrate-services rule
  I want a function whose `Layer.Layer<R, E>` parameter or return types are removed to lose the type parameters only those types read
  So that the migrated signature passes the project's own `no-unused-vars` (router `routerLayer<E>`, `makeHandler<E>`)

  Background:
    Given a file that imports `Layer` from `effect`

  Scenario: a type parameter read only by the layer parameter type is dropped
    Given `export function makeHandler<E>(layer: Layer.Layer<Services, E>) { return build(layer); }`
    When the rule runs with --fix
    Then the function is `export function makeHandler(layer: Record<string, (deps: never) => unknown>)`

  Scenario: two layer parameters that share the type parameter drop it once
    Given `export function both<E>(a: Layer.Layer<A, E>, b: Layer.Layer<B, E>) { return [a, b]; }`
    When the rule runs with --fix
    Then both parameters are factory maps and the function has no type parameter list

  Scenario: only the unread type parameter of several is dropped
    Given `export function pick<A, E>(layer: Layer.Layer<A, E>, value: A) { return value; }`
    When the rule runs with --fix
    Then the list is `<A>`

  Scenario: a generic arrow function drops its list the same way
    Given `export const start = <E>(layer: Layer.Layer<Services, E>) => build(layer);`
    When the rule runs with --fix
    Then the arrow is `(layer: Record<string, (deps: never) => unknown>) => build(layer)`

  Scenario: a type parameter still read by the return type is kept (exceptional)
    Given `export function keep<E>(layer: Layer.Layer<Services, E>): Outcome<E> { return run(layer); }`
    When the rule runs with --fix
    Then the parameter is a factory map and `<E>` stays

  Scenario: a type parameter read in the body is kept (invalid)
    Given `export function local<E>(layer: Layer.Layer<Services, E>) { const seen: E[] = []; return [layer, seen]; }`
    When the rule runs with --fix
    Then the parameter is a factory map and `<E>` stays
