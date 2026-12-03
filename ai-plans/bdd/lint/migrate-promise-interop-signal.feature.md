# Feature: a migrated airlock keeps Effect's behaviour and reports the calls that do not get the run signal (T-1598)

Source: feedback-worker run 3 (T-1517), `src/routes/feedback.ts:128`, gap R3: `Effect.tryPromise({ try: () => fetch(url, {...}), catch })` became `airlock({ classify, retryOnError: false })(() => fetch(url, {...}))` and the check reports `forward-signal`. User decision 2026-12-01 13:54 (option A): a migration keeps the behaviour of the old code, so the rule adds NO signal to a call that did not pass one. Instead it reports one note per such call, and `no-signal-swallow` / `forward-signal` keep flagging the site until the user adds `{ signal }` by hand. Specs: `packages/lint/test/rules/migrate-promise-interop-signal.spec.ts`. The frozen spec `migrate-promise-interop.spec.ts` keeps its scenario "no signal in the old try means no signal parameter".

The note is the message `noteSignal` of the row `migrate-promise-interop`, with `data.name` = the called function. It reads: "The cancellation signal is not passed to `<call>`. Fix: take `signal` in the callback and add `{ signal }` to the call to cancel the real request." The note has no fix. It is reported at the call, after `autoAirlock`. Known calls are those of `forward-signal`'s default list: `fetch` (options at argument 2, key `signal`), `setTimeout` of `node:timers/promises`, `request` of `node:http` and `node:https`, `send` of a member call (key `abortSignal`). A call that already passes a signal, or whose options the rule cannot judge (a variable, a spread), gets no note.

```gherkin
@rule:migrate-promise-interop @fix:auto @T-1598 @T-1517:R3 @G3
Scenario: fetch with options keeps the old call and gets a note
  Given `Effect.tryPromise({ try: () => fetch(url, { method: 'POST', body }), catch: toErr })`
  When the rule runs with --fix
  Then the output is `airlock({ classify: toErr, retryOnError: false })(() => fetch(url, { method: 'POST', body }))`
  And the rule also reports `noteSignal` with `name` `fetch`
```

```gherkin
@rule:migrate-promise-interop @fix:auto @T-1598
Scenario: fetch without options keeps the old call and gets a note
  Given `Effect.tryPromise({ try: () => fetch(url), catch: toErr })`
  Then the call stays `() => fetch(url)` and `noteSignal` is reported for `fetch`
```

```gherkin
@rule:migrate-promise-interop @fix:auto @T-1598
Scenario: an async block body reports one note per call without a signal
  Given `try: async () => { const a = await fetch(u1, { method: 'GET' }); const b = await fetch(u2); return [a, b]; }`
  Then the body is unchanged and `noteSignal` is reported twice, once for each `fetch`
```

```gherkin
@rule:migrate-promise-interop @fix:auto @T-1598
Scenario: Effect.promise gets the same note
  Given `Effect.promise(() => fetch(url))`
  Then the call stays `() => fetch(url)`, `classify` still rethrows, and `noteSignal` is reported for `fetch`
```

```gherkin
@rule:migrate-promise-interop @fix:auto @T-1598
Scenario: the old try declared the signal but did not pass it
  Given `try: (signal) => fetch(url)`
  Then the output keeps `(signal) => fetch(url)` and `noteSignal` is reported for `fetch`
```

```gherkin
@rule:migrate-promise-interop @fix:auto @T-1598
Scenario: a member send call gets the note with its own name
  Given `try: () => client.send(command)`
  Then the call is unchanged and `noteSignal` is reported with `name` `send`
```

```gherkin
@rule:migrate-promise-interop @fix:auto @T-1598
Scenario: a call that already has a signal in its options gets no note (exceptional)
  Given `try: () => fetch(url, { signal: AbortSignal.timeout(5000) })`
  Then the call is unchanged and only `autoAirlock` is reported
```

```gherkin
@rule:migrate-promise-interop @fix:auto @T-1598
Scenario: options the rule cannot judge get no note (exceptional)
  Given `try: () => fetch(url, opts)` and `try: () => fetch(url, { ...opts })`
  Then the call is unchanged and only `autoAirlock` is reported
```

```gherkin
@rule:migrate-promise-interop @fix:auto @T-1598
Scenario: a method named fetch and an unknown call get no note (exceptional)
  Given `try: () => client.fetch(url)`
  Then the call is unchanged and only `autoAirlock` is reported
```

```gherkin
@rule:migrate-promise-interop @fix:auto @T-1598
Scenario: a `signal` binding in the callback changes nothing (exceptional)
  Given `try: () => { const signal = other(); return fetch(url, { method: 'GET' }); }`
  Then the callback is unchanged and `noteSignal` is reported for `fetch`
```

```gherkin
@rule:migrate-promise-interop @T-1598
Scenario: the output is stable (idempotent)
  Given `airlock({ classify: toErr, retryOnError: false })((signal) => fetch(url, { signal }))`
  Then the rule reports nothing
```

Unit tests are generated from this BDD description.
