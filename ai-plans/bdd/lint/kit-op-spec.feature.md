Feature: op spec edit helpers in the kit
  As a lint rule author
  I want the type-argument reader and the op spec edits in one kit module
  So that any rule can read type arguments and edit an op spec, and migrate-run output stays byte-identical

  Scenario: typeArgsOf reads the type arguments of a parsed call and a parsed type reference in order
    Given the parsed call `op<{ errors: Gone }, Extra>('find')` and the parsed reference `Map<Db, Log>` of `type Pair = Map<Db, Log>;`
    When typeArgsOf reads each
    Then the call gives a type literal and then a type reference, and the reference gives two type references

  Scenario: typeArgsOf reads the older typeParameters spelling and keeps only objects
    Given a hand-built record whose `typeParameters.params` holds a node, the number 7 and a plain object without a type
    When typeArgsOf reads it
    Then it returns the node and the plain object, in that order
    And with `typeArguments.params` holding one node as well, it returns only that node
    And with a `typeArguments` that has no params list, it gives the `typeParameters` result

  Scenario: typeArgsOf gives an empty list when there is nothing to read (invalid)
    Given the parsed call `op('find')`, and a record whose `typeArguments` is the string 'Gone'
    When typeArgsOf reads each
    Then each gives an empty list and nothing throws

  Scenario: memberInsertEdits inserts right after the opening brace
    Given the spec literal of `op<{ deps: Db }>('find')`
    When memberInsertEdits inserts ` errors: Gone;` into it
    Then it gives exactly one edit with an empty range just after the opening brace, and the source reads `op<{ errors: Gone; deps: Db }>('find');`
    And for the empty literal of `op<{}>('find')` the source reads `op<{ errors: Gone;}>('find');`

  Scenario: memberAppendEdits appends after the type, in parentheses only when asked
    Given the member type `Gone | Lost` of `op<{ errors: Gone | Lost }>('find')`
    When memberAppendEdits appends ` | Late` without parentheses
    Then it gives exactly one edit at the end of the type, and the member reads `errors: Gone | Lost | Late`
    And for the member type `() => Gone`, appending ` | Late` with parentheses gives `(` at the type start and then `) | Late` at the type end
    And that member reads `errors: (() => Gone) | Late`

  Scenario: specMemberEdits declares a missing member after the opening brace, parts joined by its operator
    Given the literal `{ deps: Db }` with the name errors and the parts Gone and Lost
    And the literal `{ errors: Gone }` with the name deps and the parts Db and Log
    When specMemberEdits runs on each
    Then they read `{ errors: Gone | Lost; deps: Db }` and `{ deps: Db & Log; errors: Gone }`

  Scenario: specMemberEdits appends the missing parts to an existing member with its operator
    Given `{ errors: Gone }` with the errors part Lost, and `{ deps: Db }` with the deps part Log
    When specMemberEdits runs on each
    Then they read `{ errors: Gone | Lost }` and `{ deps: Db & Log }`

  Scenario: specMemberEdits puts a loosely binding member type in parentheses before the append
    Given errors types that are a union, a conditional, a function and a constructor type, and a deps type that is a union
    When specMemberEdits adds the part Late to each
    Then each reads with the old type in parentheses: `(Gone | Lost) | Late`, `(T extends U ? Gone : Lost) | Late`, `(() => Gone) | Late`, `(new () => Gone) | Late` and `(Db | Log) & Late`

  Scenario: specMemberEdits skips a part the member text already contains, even inside a longer name (invalid)
    Given `{ errors: NotFoundError }` with the parts NotFound and Gone, and `{ errors: Gone | Lost }` with the parts Gone and Lost
    When specMemberEdits runs on each
    Then the first reads `{ errors: NotFoundError | Gone }` and the second gives no edit

  Scenario: specMemberEdits counts only an identifier key with a type annotation as the member (exceptional)
    Given `{ 'errors': Gone }` and `{ errors(): Gone }`, each with the errors part Lost
    When specMemberEdits runs on each
    Then nothing throws and they read `{ errors: Lost; 'errors': Gone }` and `{ errors: Lost; errors(): Gone }`

  Scenario: identifierName gives the name of an Identifier with a string name and undefined for anything else
    Given the records `{ type: 'Identifier', name: 'Gone' }`, `{ type: 'Identifier', name: 7 }` and `{ type: 'Literal', value: 'Gone' }`, and the values undefined, null and 'Gone'
    When identifierName of the kit AST helpers reads each
    Then it gives 'Gone' for the first and undefined for each of the others, and nothing throws (valid, invalid and exceptional)
