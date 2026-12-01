# Feature: migrate-run rewrites `Effect.runSync(<call of an op>)` when the CLI hints that the callee is an op (T-1410)

The rule sees one file. `Effect.runSync(requireKey(k))` with an imported `requireKey` is not decidable there (T-1316), so it reports `fallbackRunSync`. The CLI importer scan knows the exporting file and passes the names of imported functions that are ops as the rule option `opImports`.

Scenario: a hinted op in a synchronous test callback is run and the callback becomes async
  Given the option `{ opImports: ['requireKey'] }` and `it('keys', () => { expect(Effect.runSync(requireKey(' k '))).toBe('k'); })`
  When the rule runs with --fix
  Then the call becomes `unwrap(await run(requireKey(' k '), {}))` and the callback becomes `async () =>`

Scenario: a hinted op in a `toThrow` assertion becomes a rejects assertion
  Given the option and `expect(() => Effect.runSync(requireKey(k))).toThrow(/x/)` in a synchronous `it` callback
  When the rule runs with --fix
  Then the statement becomes `await expect(run(requireKey(k), {}).then(unwrap)).rejects.toThrow(/x/)` and the `it` callback becomes async

Scenario: an already async callback is not touched except for the site
  Given the option and the same assertion in `it('x', async () => { ... })`
  Then only the statement changes

Scenario: a function expression callback of `test` becomes `async function`
  Given the option and `test('x', function () { expect(Effect.runSync(requireKey(k))).toBe('k'); })`
  Then the callback becomes `async function () {`

Scenario: no hint keeps the fallback (invalid)
  Given no option and the same site
  Then the rule reports `fallbackRunSync` and changes nothing

Scenario: a function whose async-ness is not safe to change keeps the fallback (exceptional)
  Given the option and a site in an exported sync function, in the callback of `items.map(...)`, under `.not.toThrow()`, or in a generator `it` callback, or in an `it` callback with a `done` parameter
  Then the rule reports `fallbackRunSync` and changes nothing

Scenario: a callee that is not a hinted bare name keeps the fallback (exceptional)
  Given the option `{ opImports: ['requireKey'] }` and `Effect.runSync(other(k))` or `Effect.runSync(svc.requireKey(k))`
  Then the rule reports `fallbackRunSync` and changes nothing

Scenario: the output is stable (idempotent)
  Given the rewritten output of any scenario above
  Then the rule reports nothing on it
