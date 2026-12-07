# yagni-effect/no-raw-throwing-call

Enforcer rule, phase 3 (catalogue #49; QG-10 guarantee G1, CC-17, DV-14). A third-party call inside an op body throws untyped errors and ignores the run's abort signal unless an airlock wraps it. The airlock (`airlock({ classify })` from `@better-effect/core`, usually one module per library in `airlocks/`) turns the throw into a named error and hands over the signal. This rule finds the calls that skip it.

Rule contract:
- Severity `warn` in `recommended` and `strict`; the preset `migrate-from-effect` raises it to `error` (catalogue row `no-raw-throwing-call`, lint-and-tooling-plan row 49). Mode `syntax-subset`: pure syntax, no type information, identical on oxlint, ESLint and rslint. Fix kind `none`.
- Message id `rawThrowingCall`, reported on the call expression whose result is awaited or returned (operand of `await`, argument of a `return`, or arrow expression body); for a chain such as `db.select().from(t)` the whole chain, starting at the root identifier). The catalogue row today holds the same wording under the placeholder id `found`; T-804 renames it. Text: "A third-party call inside an op does not go through an airlock, so its errors arrive untyped. Fix: Wrap it with the library's airlock (copy the recipe from the agent guide when one exists), or create `airlocks/<lib>.ts`; for a one-off call use an inline `airlock({ classify })((signal) => call(signal))`".
- Scope: such a call lexically inside the body function of an `op(...)(...)` call (`op` from `@better-effect/core`, aliases followed), including nested functions in that body, but not inside the callback of an airlock call (see below).
- Third-party call: the root identifier of the call chain is bound by an import (named, default or namespace) whose module specifier is a package: not relative (`.`, `..`), not an own-code alias (`#...`, `@/...`, `~/...`), not `@better-effect/*`, not `effect` or `@effect/*` (the migration rules own those), not `node:*` and not a bare Node builtin name (`fs`, `http`, `path`, ...; decision logged in Findings: the plan text says `node:` only, the intent is the same), and not listed in `allow`.
- Airlock call: a call whose callee is (a) `airlock(...)` itself, as in `airlock({ classify })(cb)`, (b) an identifier bound in the same file by `const x = airlock(...)`, or (c) an identifier imported from a module whose path contains a directory named in `airlockDirs`. Everything inside the callback argument of an airlock call is exempt.
- Options (schema `additionalProperties: false`): `allow: string[]` package names (a scoped name `@scope/pkg` or a bare name; subpaths such as `zod/v4` match their package), exported default `DEFAULT_ALLOW = []`; `airlockDirs: string[]`, exported default `DEFAULT_AIRLOCK_DIRS = ['airlocks']`. A custom array replaces the default.
- Not reported: an `await` of a non-call (`await promise`), a call whose result is neither awaited nor returned (`no-floating-op` and other rules own it), a call outside any op body, a call in a file that does not import the root identifier (globals such as `fetch` belong to `forward-signal`).

```gherkin
@rule:no-raw-throwing-call @phase3 @catalogue:49 @DV-14 @enforcer
Feature: yagni-effect/no-raw-throwing-call

  Background:
    Given the rule "yagni-effect/no-raw-throwing-call" is enabled at severity warn
    And the file under lint is "src/sample.ts"
    And the host is any of oxlint, ESLint or rslint
    And "op" and "airlock" are imported from "@better-effect/core"
    And "client" is bound by "import { client } from '@aws-sdk/client-dynamodb'" where a scenario uses it

  @fix:none @rule:no-raw-throwing-call @phase3 @catalogue:49 @DV-14
  Scenario: an awaited SDK call inside an op body
    Given the source
      """ts
      op()(async () => {
        const out = await client.send(cmd)
        return out
      })
      """
    When the rule runs
    Then it reports rawThrowingCall at 2:21 covering "client.send(cmd)"
    And no fix and no suggestion is offered

  @fix:none @rule:no-raw-throwing-call @phase3 @catalogue:49 @DV-14
  Scenario: a query-builder chain is one report at the chain start
    Given "db" is bound by "import { db } from 'kysely-app'"
    And the source
      """ts
      op()(async () => {
        return await db.select().from(users)
      })
      """
    When the rule runs
    Then it reports rawThrowingCall at 2:16 covering "db.select().from(users)"
    And it reports nothing else

  @fix:none @rule:no-raw-throwing-call @phase3 @catalogue:49 @DV-14
  Scenario: namespace and default imports count as third party
    Given "s3" is bound by "import * as s3 from '@aws-sdk/client-s3'" and "got" by "import got from 'got'"
    And the source
      """ts
      op()(async () => {
        await s3.putObject(input)
        await got('https://example.test')
      })
      """
    When the rule runs
    Then it reports rawThrowingCall at 2:9 covering "s3.putObject(input)"
    And it reports rawThrowingCall at 3:9 covering "got('https://example.test')"

  @fix:none @rule:no-raw-throwing-call @phase3 @catalogue:49 @DV-14
  Scenario: a call in a nested function of the op body is still inside the op
    Given the source
      """ts
      op()(async () => {
        await Promise.all(ids.map(async (id) => await client.send(cmd(id))))
      })
      """
    When the rule runs
    Then it reports rawThrowingCall at 2:49 covering "client.send(cmd(id))"

  @fix:none @rule:no-raw-throwing-call @phase3 @catalogue:49 @DV-14
  Scenario: the same call inside an inline airlock callback is valid
    Given the source
      """ts
      op()(async ({ use }) => {
        const out = await use(
          airlock({ classify: toAwsError })((signal) => client.send(cmd, { abortSignal: signal })),
        )
        return out
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-raw-throwing-call @phase3 @catalogue:49 @DV-14
  Scenario: the callback of an airlock bound in the same file is valid
    Given the source
      """ts
      const dynamo = airlock({ classify: toAwsError })
      op()(async ({ use }) => {
        return await use(dynamo((signal) => client.send(cmd, { abortSignal: signal })))
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-raw-throwing-call @phase3 @catalogue:49 @DV-14
  Scenario: a call of an airlock imported from the airlocks folder is valid
    Given "pg" is bound by "import { pg } from '../airlocks/pg.ts'"
    And "db" is bound by "import { db } from 'kysely-app'"
    And the source
      """ts
      op()(async ({ use }) => {
        return await use(pg((signal) => db.insertInto('users').values(u).execute()))
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-raw-throwing-call @phase3 @catalogue:49 @DV-14
  Scenario: an airlock behind a path alias is recognised by the airlockDirs directory name
    Given "pg" is bound by "import { pg } from '@app/airlocks/pg'"
    And "db" is bound by "import { db } from 'kysely-app'"
    And the source
      """ts
      op()(async ({ use }) => {
        return await use(pg(() => db.insertInto('users').values(u).execute()))
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-raw-throwing-call @phase3 @catalogue:49 @DV-14
  Scenario: the airlockDirs option replaces the default folder name
    Given the rule option { airlockDirs: ['gateways'] }
    And "pg" is bound by "import { pg } from '@app/airlocks/pg'"
    And "db" is bound by "import { db } from 'kysely-app'"
    And the source
      """ts
      op()(async ({ use }) => {
        return await use(pg(() => db.insertInto('users').values(u).execute()))
      })
      """
    When the rule runs
    Then it reports rawThrowingCall at 2:29 covering "db.insertInto('users').values(u).execute()"

  @fix:none @rule:no-raw-throwing-call @phase3 @catalogue:49
  Scenario: a function of own code (relative module or own alias) is valid
    Given "loadUser" is bound by "import { loadUser } from './users.ts'" and "format" by "import { format } from '#lib/format'"
    And the source
      """ts
      op()(async () => {
        await loadUser(id)
        await format(x)
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-raw-throwing-call @phase3 @catalogue:49
  Scenario: Node builtins, better-effect and effect modules are not third party for this rule
    Given "readFile" is bound by "import { readFile } from 'node:fs/promises'" and "fs" by "import fs from 'fs'"
    And the source
      """ts
      op()(async () => {
        await readFile(path)
        await fs.promises.readFile(path)
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-raw-throwing-call @phase3 @catalogue:49 @DV-14
  Scenario: the allow option exempts a package
    Given the rule option { allow: ['@aws-sdk/client-dynamodb'] }
    And the source
      """ts
      op()(async () => {
        await client.send(cmd)
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-raw-throwing-call @phase3 @catalogue:49 @DV-14
  Scenario: allow matches the package of a subpath import and nothing else
    Given the rule option { allow: ['zod'] }
    And "z" is bound by "import { z } from 'zod/v4'" and "client" by "import { client } from '@aws-sdk/client-dynamodb'"
    And the source
      """ts
      op()(async () => {
        await z.parseAsync(input)
        await client.send(cmd)
      })
      """
    When the rule runs
    Then it reports rawThrowingCall at 3:9 covering "client.send(cmd)"
    And it does not report line 2

  @fix:none @rule:no-raw-throwing-call @phase3 @catalogue:49
  Scenario: a third-party call outside an op body is valid
    Given the source
      """ts
      export async function main() {
        await client.send(cmd)
      }
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-raw-throwing-call @phase3 @catalogue:49
  Scenario: awaiting a value that is not a call is valid
    Given the source
      """ts
      op()(async () => {
        await pending
        await deps.client.send(cmd)
      })
      """
    When the rule runs
    Then it reports nothing
    And a root identifier that is not an import (deps) is not followed

  @fix:none @rule:no-raw-throwing-call @phase3 @catalogue:49
  Scenario: an op that is not from better-effect is not an op body
    Given "op" is imported from "some-other-lib"
    And the source
      """ts
      op()(async () => {
        await client.send(cmd)
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-raw-throwing-call @phase3 @catalogue:49
  Scenario: an invalid option value is rejected by the schema
    Given the rule option { allow: '@aws-sdk/client-dynamodb' }
    When the rule is configured
    Then the host reports a configuration error for the rule schema
    And an unknown option key is rejected the same way

  @fix:none @rule:no-raw-throwing-call @phase3 @catalogue:49 @DV-14
  Scenario: identical results on all hosts, no type information, idempotent
    Given the source
      """ts
      op()(async () => {
        await client.send(cmd)
      })
      """
    When the rule runs on oxlint, on ESLint without a type-aware parser and on rslint
    Then every host reports rawThrowingCall at 2:9 covering "client.send(cmd)" with the same message text
    And no host crashes or needs type information
    And running the rule again on the unchanged source gives the same report
    And the output of a --fix run equals the source, because the rule has no fix
