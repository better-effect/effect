Feature: repair sees a `use(...)` argument in the ESTree shape lint reads (T-1373)
  As the repair stage of the migration CLI, which asks lint's `callSpecOf` what a `use` argument declares
  I want a TypeScript expression turned into the small ESTree subset `callSpecOf` reads, and core callees told apart
    from look-alikes by their import binding
  So that repair and the lint rules give the same answer, and a shape outside the subset gives no answer at all

  Background:
    Given a source text parsed by TypeScript with parent pointers
    And the argument under test is the first argument of the first `use(...)` call in that source

  @T-1373
  Scenario: a bare name and a parenthesised expression (valid)
    Given `use(target)` and `use((deliver)(target))`
    When the argument is converted
    Then `target` is an `Identifier` named `target`
    And the parentheses vanish: the callee of the second is the `Identifier` `deliver`

  @T-1373
  Scenario: a call keeps its callee, its arguments and its type arguments (valid)
    Given `use(deliver(a, b))` and `use(load<Row, Boom>(id))`
    When the arguments are converted
    Then each is a `CallExpression` with the converted callee and arguments in order
    And the call without type arguments has `typeArguments` undefined
    And the call with type arguments lists one param per type argument, and each param reads back as its source text

  @T-1373
  Scenario: member access by name and by index (valid)
    Given `use(svc.repo.load(id))` and `use(table[key](id))`
    When the arguments are converted
    Then the dotted callee is a non-computed `MemberExpression` chain `svc` → `repo` → `load`
    And the indexed callee is a computed `MemberExpression` whose property is the converted index expression

  @T-1373
  Scenario: array literals and spreads (valid)
    Given `use(all([first(), ...rest]))`
    When the argument is converted
    Then the array is an `ArrayExpression` whose elements are the converted call and a bare `SpreadElement`

  @T-1373
  Scenario: object literals with every member kind (valid)
    Given `use(provide(op(), { db, log: makeLog, 'q': q, 7: seven, [dynamic]: value, ...more }))`
    When the argument is converted
    Then the object is an `ObjectExpression` with one record per member
    And a shorthand member has `shorthand` true and the same `Identifier` as key and value
    And a named, a string and a numeric key become an `Identifier`, a `Literal` string and a `Literal` number
    And a computed key is the converted key expression with `computed` true
    And a spread member is a bare `SpreadElement`

  @T-1373
  Scenario: arrows with an expression body and with a block body (valid)
    Given `use(all(xs.map((x) => deliver(x))))`, `use(all(xs.map(async (x) => deliver(x))))` and
      `use(all(xs.map((x) => { return deliver(x); })))`
    When the arguments are converted
    Then an expression body is converted, async or not
    And a block body is a bare `BlockStatement`

  @T-1373
  Scenario: every converted node reads back as its own source text (valid)
    Given `use(svc.load<Row>((id)))`
    When the argument is converted
    Then the text of the root, the callee, the member object and the type argument is the source text of each
    And the text of the unwrapped `(id)` is `id`
    And the text of a record the view did not make is the empty string

  @T-1373
  Scenario: a named core import resolves to its export, aliased or not (valid)
    Given a file importing `all` and `recover as rescue` from `@better-effect/core`, `race` from `@better-effect/kit`,
      and `'any' as first` from `@better-effect/core`
    When callees are resolved
    Then `all` is `all`, `rescue` is `recover`, `race` is `race` and `first` is `any`
    And the name `recover` itself, which the file never binds, is no core export

  @T-1373
  Scenario: lint's `callSpecOf` answers through the view as the lint rules do (valid)
    Given core `all`, `recover as rescue` and `op` imported, an own `deliver` op
    When `callSpecOf` reads `use(all(xs.map((x) => deliver(x))))`, `use(rescue(deliver(t), { Boom: () => 0 }))`
      and `use(op<{ errors: Boom }>('step')(async () => 1))`
    Then the mapped `all` has the query of `deliver` inside an `Op<unknown, ...>` type
    And `rescue` has deps `Deps<ReturnType<typeof deliver>>`, an empty error and no `typeof rescue`
    And the migrated op call reads its spec back through the text: `ReturnType<ReturnType<typeof op<{ errors: Boom }>>>`

  @T-1373
  Scenario: shapes outside the subset become `Unsupported` (invalid)
    Given an optional call, an optional member callee, a non-null member object, a `this` member object, `new`,
      `as`, a function expression, a template literal, a string literal, an array hole, a bigint key, a computed
      template key and a method member
    When each is converted
    Then the node itself (or the part named) is a record of type `Unsupported` and nothing else
    And `callSpecOf` gives no answer for an unsupported root or an unsupported callee

  @T-1373
  Scenario: a look-alike of a core name is no core export (invalid)
    Given `all` declared by the file itself, imported from `effect`, from a core subpath, by a type-only import, as
      a type-only specifier, as a default import, or only named by a side-effect import of core
    When the callee `all` is resolved
    Then it is no core export
    And `callSpecOf` reads `use(all([deliver()]))` in the own-function file as `ReturnType<typeof all>`

  @T-1373
  Scenario: a callee that is not a named identifier record resolves to nothing (invalid)
    Given a core import of `all`
    When the resolver is asked about a `MemberExpression`, `undefined`, `null`, the string `all` and an
      `Identifier` whose name is not a string
    Then each answer is undefined

  @T-1373
  Scenario: empty arguments, literals and type argument lists (exceptional)
    Given `use(deliver())`, `use(all([]))`, `use(provide(op(), {}))` and the malformed `use(deliver<>())`
    When the arguments are converted
    Then the empty argument list, the empty array and the empty object convert to empty lists
    And the empty type argument list is a `typeArguments` record with no params

  @T-1373
  Scenario: a malformed argument is converted from what the parser recovered (exceptional)
    Given the unclosed `use(deliver(a)` and the gap `use(deliver(, b))`
    When the arguments are converted
    Then the unclosed call is still a `CallExpression` with its one argument
    And the missing argument is dropped, leaving only `b`

  @T-1373
  Scenario: a file with no usable import declaration knows no core export (exceptional)
    Given an empty file, a file with code but no imports, and a file whose core import misses its module specifier
    When callees `all`, `recover` and the empty name are resolved
    Then every answer is undefined

  @T-1373
  Scenario: a node that never came from a source text (exceptional)
    Given an identifier built by the TypeScript factory, with no position in the file
    When it is converted
    Then the record is still an `Identifier` with its name
    And its text is the empty string: there is no source text to read it from

Unit tests are generated from this BDD description.
