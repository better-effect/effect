# Feature: migrate-tagged-error reads the failure tag through a union alias (T-1596)

A failure is told apart by `name` (DL-58). The rule rewrites `e._tag` to `e.name` only when the file proves `e` is a failure; a parameter annotated with one failure class of the file counts. A parameter annotated with `type AppError = A | B | C`, where every member is a failure class declared in the same file, is just as certain, so it counts too: also an inline union `A | B`, and an alias whose members are such aliases or classes. The next rule in the chain, `no-nonexhaustive-switch`, then adds `default: return e satisfies never;` to the `switch (e.name)`.

Scenario: a switch on `_tag` of a parameter typed with a union alias of failure classes
  Given `class A extends Data.TaggedError('A')<{ message: string }> {}`, the same for `B`, `export type AppError = A | B;` and `(error: AppError) => { switch (error._tag) { case 'A': ...; case 'B': ... } }`
  When the rule runs with --fix
  Then the classes get the `NamedError` heritage and the switch reads `switch (error.name)`; nothing else changes

Scenario: a comparison on a parameter typed with an inline union
  Given `(e: A | B) => e._tag === 'A'`
  Then it becomes `e.name === 'A'`

Scenario: an alias of aliases and a comparison in an `if`
  Given `type Wide = AppError | C;` and `(e: Wide) => { if (e._tag === 'C') return 1; return 0; }`
  Then the read becomes `e.name`

Scenario: an alias with one member that is not a failure class of the file is left alone (exceptional)
  Given `type Mixed = A | { _tag: 'Plain' }` or `type Mixed = A | string` and a switch on `_tag` of a `Mixed` parameter
  Then only the classes change, the `_tag` read stays

Scenario: an alias the file cannot see through is left alone (exceptional)
  Given an alias imported from another module, or a generic alias `type Box<T> = A | T` used as `Box<B>`
  Then the `_tag` read stays

Scenario: a union of plain data classes is not a failure union (invalid)
  Given plain data classes `class Circle { readonly _tag = 'Circle'; }`, the same for `Square`, `type Shape = Circle | Square` and `(s: Shape) => s._tag === 'Circle'`
  Then there is no report: members that are not failure classes never prove a failure

Scenario: the output is stable (idempotent)
  Given the output of the first scenario (classes already `NamedError`)
  Then the rule reports nothing on it

Unit tests are generated from this BDD description.
