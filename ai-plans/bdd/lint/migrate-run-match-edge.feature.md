# Feature: migrate-run turns `Effect.match` at the run edge into a branch on the result kind (T-1596)

`Effect.runPromise(Effect.match(op, { onSuccess, onFailure }))` folds the failure into a value inside Effect, then runs. In better-effect the run returns a result with four kinds, so the same edge reads `result.kind`: `ok` goes to `onSuccess`, `failure` to `onFailure`, and `defect` and `aborted` propagate through a `case 'defect': case 'aborted':` group that returns `panic(causeOf(result))` (a raw `throw` is banned in user code), and the `default` returns `result satisfies never`, so the output passes `no-nonexhaustive-switch`. The branch is written with `switch` (D-29) once, at the app's own edge helper (DL-97): the rewrite applies only where the run is the final `return` of an async function, which is that helper. The report stays `autoRun`.

Scenario: the worker edge helper becomes a run plus one switch on kind
  Given an async function whose last statement in a `try` is `return await Effect.runPromise(Effect.match(program, { onFailure: (error) => toErrorResponse(error, headers), onSuccess: (response) => (headers ? withHeaders(response, headers) : response) }))`
  When the rule runs with --fix
  Then the statement becomes `const result = await run(program, {});` followed by `switch (result.kind)` with `case 'ok'` (binds the handler parameter to `result.value`, returns the handler body), `case 'failure'` (binds the parameter to `result.error`, returns the body), `case 'defect'` and `case 'aborted'` sharing `return panic(causeOf(result));`, and `default: return result satisfies never;` (the names `panic` and `causeOf` get an `Op` suffix when the file already declares them)
  And the parentheses around an arrow body are dropped, the rest of the file is byte-identical

Scenario: handlers given by reference are called with the value or the error
  Given `return Effect.runPromise(Effect.match(load(id), { onSuccess: render, onFailure: renderError }))` in an async function, in either property order
  When the rule runs with --fix
  Then `case 'ok'` returns `render(result.value)` and `case 'failure'` returns `renderError(result.error)`, and the operand is run as `run(load(id), {})`

Scenario: the result name does not clash (exceptional)
  Given the same site in a function that already has a binding called `result`
  Then the result is called `result2`

Scenario: any other shape is reported and left unchanged (invalid)
  Given the match run is assigned (`const r = await Effect.runPromise(Effect.match(...))`), or sits in a function that is not async, or a handler is an arrow with a block body, or a handler has no single plain identifier parameter, or the second argument is not an object literal with exactly `onSuccess` and `onFailure`
  When the rule runs with --fix
  Then it reports `autoRun` and changes nothing (no `unwrap(await run(Effect.match(...)))` that mixes the two worlds)

Scenario: the output is stable (idempotent)
  Given the rewritten output of the first scenario
  Then the rule reports nothing on it

Unit tests are generated from this BDD description.
