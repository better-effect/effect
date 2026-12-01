# Feature: schema/parse-error (packages/schema, src/parse-error.ts, src/format-issues.ts)

`ParseError` is the typed failure of `decode` and `encode` (D-32, schema.d.ts §2). It is a core `Tagged` failure (core has `Tagged` today and no `NamedError`; renaming is a follow-up). Rules:
- An `Error` with `name === 'ParseError'`, and two fields: `issues` and `message`.
- An issue has exactly two fields: `message` (the validator's text, unchanged) and `path` (a fresh array of plain keys: strings, numbers, symbols; `{ key }` segments are unwrapped; `[]` is the root). The rejected input, `received`, `expected`, `code` and any other vendor field are never copied.
- `message` is `formatIssues(issues)`: one line per issue, `path: message` with keys joined by `.`; a root issue has no prefix and no colon; an empty list gives the empty text.
- The rejected input is never in the issues or the message by default. `formatIssues(issues, { includeInput: true, input })` is the opt-in: it appends `, got <value>` (a string in single quotes) to each issue whose path leads to a value in `input`, reading own properties only and never throwing.
- The wire form (`toJSON`) is `{ name: 'ParseError', issues, message }`.
- Applications may build one: `new ParseError({ issues, message })`.

Background:
  Given hand-written Standard Schema validators that report the issues named in each scenario

@D-32
Scenario: a ParseError is an Error named ParseError with issues and message
  Given a validator reporting one issue `{ message: 'Expected a name', path: ['name'] }`
  When its input is decoded and the failure is read
  Then the failure is an instance of Error, its `name` is 'ParseError', `issues` has one entry and `message` is 'name: Expected a name'
  And `String(failure)` is 'ParseError: name: Expected a name'

@D-32
Scenario: every issue has a message and a flattened path of plain keys
  Given a validator reporting paths `['user', 0, 'tags']`, `[{ key: 'user' }, { key: 1 }, 'x']`, and a symbol key S
  When decoded
  Then the issue paths are `['user', 0, 'tags']`, `['user', 1, 'x']` and `[S]`
  And each path is an array of strings, numbers and symbols only

@D-32
Scenario: a missing or empty path is the root
  Given a validator reporting one issue without a path and one with `path: []`
  When decoded
  Then both issues have `path` equal to `[]`

@D-32
Scenario: only message and path are copied from the validator's issues
  Given a validator whose issue is `{ message: 'm', path: ['a'], input: 'secret-token', received: 'secret-token', expected: 'string', code: 'invalid_type' }`
  When decoded
  Then the issue has exactly the keys `message` and `path`
  And `JSON.stringify` of the failure does not contain 'secret-token'

@D-32
Scenario: the issues are copies, not the validator's own arrays
  Given a validator that keeps its issue objects and path arrays, and the failure got from decoding
  When the validator's path array is changed afterwards
  Then the failure's issue path is unchanged

@D-32
Scenario: the message lists one line per issue as path: message
  Given a validator reporting `{ message: 'too short', path: ['a', 'b'] }`, `{ message: 'bad', path: [] }` and `{ message: 'odd', path: ['list', 2] }`
  When decoded
  Then the message is the three lines 'a.b: too short', 'bad' and 'list.2: odd' joined with newlines
  And it equals `formatIssues(failure.issues)`

@D-32
Scenario: a symbol key prints as Symbol(description) in the message
  Given an issue with path `[Symbol('k'), 'x']`
  When formatted
  Then the line starts with 'Symbol(k).x: '

@D-32
Scenario: formatIssues of an empty list is the empty text
  When `formatIssues([])` runs
  Then the result is ''

@D-32
Scenario: by default the rejected input never appears in the message
  Given a real `zod/mini` schema `z.object({ password: z.string().check(z.minLength(8, 'too short')) })` and the input `{ password: 'hunter2' }`
  When it is decoded
  Then the failure's message is 'password: too short' and neither the message nor the JSON of the failure contains 'hunter2'

@D-32
Scenario: includeInput appends the value found at each issue's path
  Given issues with paths `['password']` and `['tags', 1]` and the input `{ password: 'hunter2', tags: ['a', 'b'] }`
  When `formatIssues(issues, { includeInput: true, input })` runs
  Then the lines end with ", got 'hunter2'" and ", got 'b'" (the value rendered as a bounded, readable text)

@D-32
Scenario: includeInput appends nothing when the path leads nowhere
  Given an issue with path `['missing', 'deep']` and the input `{ other: 1 }`
  When formatted with `includeInput: true`
  Then the line is 'missing.deep: <message>' with nothing appended

@D-32
Scenario: includeInput reads own properties only and never throws
  Given an input whose property getter throws, and an input where the path goes through an inherited property (`toString`)
  When formatted with `includeInput: true`
  Then the call does not throw, the throwing getter prints '<unreadable>', and the inherited property appends nothing

@D-32
Scenario: includeInput false behaves like the default
  Given the same issues and input
  When formatted with `{ includeInput: false }`
  Then the text equals the default text and contains no 'got'

@D-32
Scenario: the wire form of a ParseError
  Given a failure with one issue
  When `JSON.stringify(failure)` runs
  Then the parsed JSON has exactly `name: 'ParseError'`, `issues` (message and path only) and `message`

@D-32
Scenario: applications can build a ParseError and tell it apart by name
  Given `new ParseError({ issues: [{ message: 'x', path: ['a'] }], message: 'a: x' })`
  Then it is an Error with name 'ParseError', and `recover(op, { ParseError })` accepts it by that name
  And creating it without `issues` is a type error, and an issue with an `input` field is a type error (type test)

@D-32
Scenario: formatIssues with includeInput true requires the input
  Then `formatIssues(issues, { includeInput: true })` is a type error and `formatIssues(issues, { includeInput: true, input })` compiles (type test)

Unit tests are generated from this BDD description.
