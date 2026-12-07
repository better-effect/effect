# @better-effect/no-manual-release

Enforcer rule, backlog batch D (plan row #35, QG-10 guarantee G4, DV-21, CC-05; task T-948). A lease, permit or resource handle that is declared with `using` or `await using` is released by the block that owns it, exactly once, on ok, failure, defect and abort. A hand-written `release()` / `dispose()` / `[Symbol.dispose]()` on the same binding either runs the cleanup twice or, when it sits on one branch only, hides which path really releases. `require-using` (error) catches the opposite mistake (a `const` that never releases); this rule catches the redundant manual call.

Status of the API: `resource` exists in core wave A (`packages/core/src/resource.ts`). Leases and permits (a pool `lease`, a semaphore `acquire`) belong to later waves; their shapes follow the catalogue text and the `require-using` feature and are matched by name, so the matching branches stay dormant until such an API exists (precedent T-805, T-811). The sources below import nothing; the Background says which names come from where. Specs prepend the imports.

Rule contract:
- Severity `warn` (catalogue row `no-manual-release`; presets `recommended`, `strict`, `migrate-from-effect`; voice decision: warning). Mode `syntax`: no type information, identical on oxlint, ESLint and rslint. Fix kind `suggestion`, never autofix: removing a line changes control flow when the call was conditional, so a person confirms it.
- Message id `manualRelease`, reported on the call expression of the manual release (start at the callee object, so `await h.release()` reports from `h`, not from `await`). Text (catalogue): "`release()`, `dispose()` or `[Symbol.dispose]()` is called by hand on a lease, permit or resource, so cleanup may run twice or be skipped. Fix: Declare it with `using` or `await using` and let the scope release it".
- Suggestion id `removeManualRelease`, text: what "The block that declares the binding already releases it", fix "Delete the manual call". Offered only when the binding is declared with `using` or `await using` AND the call, with one optional outer `await`, is the whole expression of an expression statement. The statement is deleted; when it is alone on its line the whole line (indentation and line break) goes, otherwise only the statement text. For a binding declared with `const` there is no suggestion: `require-using` converts the binding, and after that this rule offers the deletion.
- Handle binding (the same acquisition shapes as `require-using`, exported constants `RESOURCE_FACTORIES = ['resource']`, `LEASE_METHODS = ['lease']`, `PERMIT_METHODS = ['acquire']` are reused from the kit): the initialiser of a `const`, `using` or `await using` declaration with a single identifier is `use(<resource-call>)` or `ctx.use(<resource-call>)` (the call is `resource` imported from `@better-effect/core`, aliases followed, or a const bound once in the same file to such a call), or a call of a method named `lease` or `acquire` on a receiver whose root identifier is imported from `@better-effect/*` or bound in the same file to a call of such an import; one optional outer `await`.
- A manual call is: a call whose callee is a member of the handle binding, with a property named in `methods` (non-computed `h.release()`), or a computed well-known symbol member written as an entry such as `[Symbol.dispose]` (`h[Symbol.dispose]()`). Optional chaining (`h?.release()`) counts. Every reference of the binding counts, also inside nested functions (a call in a callback is still a manual call), but a different binding or an alias (`const h2 = h; h2.release()`) is not followed.
- Options: `{ methods?: string[] }`, default constant `DEFAULT_RELEASE_METHODS = ['release', 'dispose', '[Symbol.dispose]', '[Symbol.asyncDispose]']`. A custom array replaces the default. No other keys (`additionalProperties: false`); entries are strings.
- Not reported: a handle with no manual call, a method of that name on any object that is not a handle binding (`lock.release()` of another library, `other.release()`), a `const` whose initialiser is not an acquisition.
- One report per manual call; the same suggestion text on every host.

```gherkin
@rule:no-manual-release @phase3 @catalogue:35 @DV-21 @enforcer
Feature: @better-effect/no-manual-release

  Background:
    Given the rule "@better-effect/no-manual-release" is enabled at severity warn
    And the file under lint is "src/sample.ts"
    And the host is any of ESLint 10, oxlint or rslint
    And "op" and "resource" are imported from "@better-effect/core"
    And "pool" and "semaphore" are imported from "@better-effect/sync"

  @fix:suggest @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: a lease declared with await using is also released by hand
    Given the source
      """ts
      const conns = pool({ size: 4 })
      op()(async () => {
        await using lease = await conns.lease('db')
        await work(lease.value)
        lease.release()
      })
      """
    When the rule runs
    Then it reports manualRelease at 5:3 covering "lease.release()"
    And applying suggestion removeManualRelease gives
      """ts
      const conns = pool({ size: 4 })
      op()(async () => {
        await using lease = await conns.lease('db')
        await work(lease.value)
      })
      """

  @fix:suggest @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: a permit declared with using is disposed by hand
    Given the source
      """ts
      const gate = semaphore(2)
      op()(async () => {
        using permit = gate.acquire()
        await work()
        permit[Symbol.dispose]()
      })
      """
    When the rule runs
    Then it reports manualRelease at 5:3 covering "permit[Symbol.dispose]()"
    And applying suggestion removeManualRelease gives
      """ts
      const gate = semaphore(2)
      op()(async () => {
        using permit = gate.acquire()
        await work()
      })
      """

  @fix:suggest @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: an awaited async disposal of a resource handle is removed with its await
    Given the source
      """ts
      op()(async ({ use }) => {
        await using dir = await use(resource(makeDir, removeDir))
        await work(dir.value)
        await dir[Symbol.asyncDispose]()
      })
      """
    When the rule runs
    Then it reports manualRelease at 4:9 covering "dir[Symbol.asyncDispose]()"
    And applying suggestion removeManualRelease gives
      """ts
      op()(async ({ use }) => {
        await using dir = await use(resource(makeDir, removeDir))
        await work(dir.value)
      })
      """

  @fix:none @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: a permit bound with const is reported without a suggestion
    Given the source
      """ts
      const gate = semaphore(2)
      op()(async () => {
        const permit = gate.acquire()
        await work()
        permit[Symbol.dispose]()
      })
      """
    When the rule runs
    Then it reports manualRelease at 5:3 covering "permit[Symbol.dispose]()"
    And the report has no suggestions
    And "require-using" owns the const binding, so there is nothing to delete yet

  @fix:none @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: the release is an expression inside another statement
    Given the source
      """ts
      op()(async ({ use }) => {
        await using dir = await use(resource(makeDir, removeDir))
        const done = await work(dir.value)
        done && dir.release()
      })
      """
    When the rule runs
    Then it reports manualRelease at 4:11 covering "dir.release()"
    And the report has no suggestions
    And deleting the whole statement would also drop the `done` test, so nothing is offered

  @fix:none @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: a manual release in a callback is reported, the arrow body is not a statement
    Given the source
      """ts
      const conns = pool({ size: 4 })
      op()(async () => {
        await using lease = await conns.lease('db')
        queueMicrotask(() => lease.release())
      })
      """
    When the rule runs
    Then it reports manualRelease at 4:24 covering "lease.release()"
    And the report has no suggestions

  @fix:suggest @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: each manual call is reported on its own
    Given the source
      """ts
      const conns = pool({ size: 4 })
      op()(async () => {
        await using lease = await conns.lease('db')
        lease.release()
        lease.release()
      })
      """
    When the rule runs
    Then it reports manualRelease at 4:3 covering "lease.release()"
    And it reports manualRelease at 5:3 covering "lease.release()"
    And each report offers removeManualRelease for its own statement

  @fix:suggest @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: dispose is a default method name
    Given the source
      """ts
      const conns = pool({ size: 4 })
      op()(async () => {
        await using lease = await conns.lease('cache')
        lease.dispose()
      })
      """
    When the rule runs
    Then it reports manualRelease at 4:3 covering "lease.dispose()"
    And applying suggestion removeManualRelease gives
      """ts
      const conns = pool({ size: 4 })
      op()(async () => {
        await using lease = await conns.lease('cache')
      })
      """

  @fix:none @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: the methods option replaces the default list
    Given the rule option { methods: ['release'] }
    And the source
      """ts
      const conns = pool({ size: 4 })
      op()(async () => {
        await using lease = await conns.lease('queue')
        lease.dispose()
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:suggest @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: the methods option can name another method
    Given the rule option { methods: ['close'] }
    And the source
      """ts
      const conns = pool({ size: 4 })
      op()(async () => {
        await using lease = await conns.lease('files')
        lease.close()
      })
      """
    When the rule runs
    Then it reports manualRelease at 4:3 covering "lease.close()"
    And applying suggestion removeManualRelease gives
      """ts
      const conns = pool({ size: 4 })
      op()(async () => {
        await using lease = await conns.lease('files')
      })
      """

  @fix:none @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: a handle that the block releases and nobody touches is valid
    Given the source
      """ts
      const conns = pool({ size: 4 })
      op()(async ({ use }) => {
        await using lease = await conns.lease('db')
        using permit = gate.acquire()
        await using dir = await use(resource(makeDir, removeDir))
        await work(lease.value, dir.value)
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: release on an object that is not a better-effect handle is valid
    Given "makeLock" is imported from "some-lib"
    And the source
      """ts
      op()(async () => {
        const lock = makeLock()
        await work()
        lock.release()
        lock[Symbol.dispose]()
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: an acquire of another library is not a permit
    Given "timer" is imported from "some-lib"
    And the source
      """ts
      op()(async () => {
        using t = timer.acquire()
        t[Symbol.dispose]()
      })
      """
    When the rule runs
    Then it reports nothing
    And the receiver root "timer" is not imported from a better-effect module

  @fix:none @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: a call on another binding or on an alias is not followed
    Given the source
      """ts
      const conns = pool({ size: 4 })
      op()(async () => {
        await using lease = await conns.lease('db')
        const same = lease
        same.release()
        other.release()
      })
      """
    When the rule runs
    Then it reports nothing
    And syntax alone does not follow the alias "same"

  @fix:none @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: an invalid option value is rejected by the schema
    Given the rule option { methods: 'release' }
    When the rule is configured
    Then the host reports a configuration error for the rule schema
    And the option { methods: [1] } and the unknown key { names: [] } are rejected the same way

  @fix:suggest @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: applying the suggestion makes a second pass clean
    Given the source
      """ts
      const conns = pool({ size: 2 })
      op()(async () => {
        await using lease = await conns.lease('jobs')
        lease.release()
      })
      """
    When the rule runs and suggestion removeManualRelease is applied
    And the rule runs again on the output
    Then the second run reports nothing

  @fix:suggest @rule:no-manual-release @phase3 @catalogue:35 @DV-21
  Scenario: identical reports on all hosts, no type information
    Given the source
      """ts
      const conns = pool({ size: 8 })
      op()(async () => {
        await using lease = await conns.lease('search')
        lease.release()
      })
      """
    When the rule runs on ESLint 10 without a type-aware parser, on oxlint and on rslint
    Then every host reports manualRelease at 4:3 covering "lease.release()" with the same message text
    And hosts that apply suggestions offer removeManualRelease with the same output
    And no host crashes or needs type information
```
