# Import hygiene after the services, generator and resource rewrites (T-1390)

Router run 6 (T-852): the router's own `oxlint --deny-warnings` reported 10 import leftovers on the upgraded tree
(`no-unused-vars` x4, `typescript/no-import-type-side-effects` x6). The rules that remove the last value use of an
imported name now decide per specifier: a value import, a type import, or no import at all; a declaration whose
specifiers are all types becomes `import type { ... }`; a resource rewrite that replaces the last use of a
better-effect name takes the import along.

## Kit `import-kind` (packages/lint/src/kit/import-kind.ts)

```gherkin
Feature: one helper decides how an import specifier survives a rewrite
  As a migrate rule author
  I want to know how a file still mentions an imported name and to rewrite the declaration accordingly
  So that no rule leaves an unused `type X` or a value import whose names are all types

  Scenario: a name read as a value is a value use
    Given `import { Store } from './s'` and `Store.of(1)` elsewhere
    When the use of Store is read
    Then it is value

  Scenario: a name named only by type references is a type use
    Given `import { Store } from './s'` and `(s: Store) => s`
    When the use of Store is read
    Then it is type

  Scenario: a name with no mention outside its import is not used
    Given `import { Store } from './s'` and nothing else names Store
    Then the use is none

  Scenario: mentions the caller rewrites do not count
    Given `Store.alb` that the caller replaces
    When the use is read without that mention
    Then it is none

  Scenario: a typeof query, a re-export and other mentions count as value uses (exceptional)
    Given `type T = typeof Store`, or `export { Store }`
    Then the use is value, so such an import keeps its value form

  Scenario: property labels name no binding (exceptional)
    Given `a.Store`, `{ Store: 1 }` and `Other.Store` in a type
    Then the use of Store is none

  Scenario: a value specifier becomes inline type beside a value specifier
    Given `import { Store, storeConst } from './s'` and the fate type for Store
    Then the declaration reads `import { type Store, storeConst } from './s'`

  Scenario: the only specifier becomes a top-level type import
    Given `import { Store } from './s'` and the fate type for Store
    Then the declaration reads `import type { Store } from './s'`

  Scenario: a specifier joins inline type specifiers and the declaration is hoisted
    Given `import { Store, type Page } from './s'` and the fate type for Store
    Then the declaration reads `import type { Store, Page } from './s'` with no inline type left

  Scenario: a dropped specifier goes with its comma wherever it stands
    Given the first, a middle or the last of three specifiers dropped
    Then the other two stay in order, separated as before

  Scenario: a declaration that loses every specifier goes with its line
    Given `import { Store } from './s';` on its own line and the fate drop
    Then the line is removed

  Scenario: added value names are appended, also after a dropped last specifier
    Given `import { Delivery, makeRequest }`, Delivery dropped and `deliveryAlb` added
    Then the declaration reads `import { makeRequest, deliveryAlb }`
    And a declaration whose only specifier is dropped while a name is added keeps the added name

  Scenario: a multi-line list keeps its layout
    Given a list written one specifier per line with a trailing comma, the first one dropped
    Then the others stay one per line with the trailing comma

  Scenario: no edit when nothing changes, and none for an import type declaration (exceptional)
    Given an empty fate map, fates equal to the current form, or `import type { Store }`
    Then there is no edit

  Scenario: a default import beside a list that empties keeps the default (exceptional)
    Given `import Fallback, { Store } from './s'` and Store dropped
    Then the declaration reads `import Fallback from './s'`

  Scenario: a namespace import is never rewritten (exceptional)
    Given `import * as S from './s'`
    Then there is no edit and no hoisting

  Scenario: a replacement that takes the last use of a better-effect name takes its import along
    Given `import { op, orElse } from '@better-effect/core'`, `op` used elsewhere and `orElse(...)` only inside the replaced range
    When the replacement text does not name orElse
    Then the edits remove orElse and keep op

  Scenario: a name the replacement still writes, or that is used outside the range, stays
    Given the replacement text names orElse, or orElse is also used after the range
    Then there is no edit

  Scenario: imports the replacement never touched stay (exceptional)
    Given an unused `settle` import of the user, an `effect` or relative import, and `import type { Deps }`
    Then there is no edit for any of them
```

## Rules

```gherkin
Feature: migrate rules leave no unused or side-effect imports behind
  As a user who runs the codemod on a project with `no-unused-vars` and `no-import-type-side-effects`
  I want the rewritten imports to pass that lint
  So that `pnpm run check` stays green after the upgrade

  @rule:migrate-services @T-1390 @router:test/fixtures.ts:3
  Scenario: a listed service import that nothing names any more goes
    Given the option serviceImports RouterConfig and `import { readConfig, RouterConfig, type RouterSettings } from './config.ts'`
    And an earlier pass rewrote `Layer.succeed(RouterConfig, ...)`, so nothing names RouterConfig
    When the rule runs with --fix
    Then it reports autoServiceImport and the import reads `import { readConfig, type RouterSettings } from './config.ts'`

  @rule:migrate-services @T-1390 @router:src/index.ts:7
  Scenario: the type specifier a static rewrite left goes in the next pass
    Given the option serviceImports RouterLog and `import { type RouterLog, routerLogConsole } from './metrics.ts'` with only `routerLogConsole` read
    When the rule runs with --fix
    Then the import reads `import { routerLogConsole } from './metrics.ts'`

  @rule:migrate-services @T-1390 @router:test/delivery.test.ts:5
  Scenario: a multi-line import loses the service and keeps its layout
    Given the option serviceImports Delivery and a one-per-line import of Delivery, makeRequest and `type SendOutcome`
    And nothing names Delivery
    Then Delivery goes and the other two stay one per line

  @rule:migrate-services @T-1390
  Scenario: an import whose only specifier is an unused listed service goes with its line
    Given the option serviceImports Delivery and `import { Delivery } from './delivery.ts';` with no use
    Then the line is removed

  @rule:migrate-services @T-1390 @router:src/aws.ts:8
  Scenario: the only specifier, named only in types, becomes a top-level type import
    Given the option serviceImports SecretStore and `import { SecretStore } from './secrets.ts'` named only as a type
    Then the import reads `import type { SecretStore } from './secrets.ts'`

  @rule:migrate-services @T-1390 @router:src/aws.ts:9
  Scenario: a service beside inline type specifiers hoists the declaration
    Given the option serviceImports LifecycleTable and `import { LifecycleTable, type QueryPage } from './targets.ts'` named only in types
    Then the import reads `import type { LifecycleTable, QueryPage } from './targets.ts'`

  @rule:migrate-services @T-1310 @T-1390
  Scenario: a static use rewrite keeps the class as an inline type for one pass
    Given `import { Delivery, makeRequest } from './delivery.ts'` and `Delivery.alb`
    When the rule runs with --fix once
    Then the import reads `import { type Delivery, makeRequest, deliveryAlb }` and a second pass drops `type Delivery`
    (the use edit can lose to another rule's edit in the same pass; the next pass only rewrites a use whose class is still imported)

  @rule:migrate-services @T-1390
  Scenario: a name used only in a typeof query, a re-exported name, a namespace and a default import stay (exceptional)
    Given listed services read as `typeof RouterConfig`, re-exported with `export { Delivery }`, imported as `* as Cfg` or as a default
    Then there is no report

  @rule:migrate-services @T-1390
  Scenario: an inline type service that is still named in a type stays (exceptional)
    Given the option serviceImports RouterConfig and `import { type RouterConfig, text }` with `(c: RouterConfig) => text(c)`
    Then there is no report

  @rule:migrate-services @T-879 @T-1390
  Scenario: the R of an op type hoists an import whose other specifiers are inline types
    Given `import { Store, type Page } from './store.ts'` and `Op<Page, NotFound, Store>`
    Then the R reads `{ store: Store }` and the import reads `import type { Store, Page } from './store.ts'`

  @rule:migrate-gen @T-888 @T-1390
  Scenario: a generator that yields the service hoists an import whose other specifiers are inline types
    Given `import { Store, type Page } from './store.ts'` and `yield* Store` as the only value use
    Then the import reads `import type { Store, Page } from './store.ts'`

  @rule:migrate-gen @T-1390
  Scenario: two services of one declaration yielded by one generator are rewritten in one edit
    Given `import { Store, Cache } from './services.ts'` and a generator that yields both
    Then the import reads `import type { Store, Cache } from './services.ts'`

  @rule:migrate-gen @T-1390
  Scenario: a service still read as a value beside a yielded one keeps the inline form (exceptional)
    Given `import { Store, Cache } from './services.ts'`, both yielded, and `Cache.of` read elsewhere
    Then the import reads `import { type Store, Cache } from './services.ts'`

  @rule:migrate-resources @T-1314 @T-1390 @router:src/cli/aws-secrets.ts:9
  Scenario: a release that replaces the last orElse takes its import along
    Given `import { op, orElse } from '@better-effect/core'` with `op` used elsewhere and `orElse(removeDir(dir), () => undefined)` as the release
    When the rule runs with --fix
    Then the release reads `settle(shield(removeDir(dir)))` and the import reads `import { op } from '@better-effect/core'`

  @rule:migrate-resources @T-1390
  Scenario: an orElse still used elsewhere, or an unused import the rewrite never touched, stays (exceptional)
    Given orElse also read after the resource, or an unused `settle` import with a plain release
    Then the import keeps those names
```

## CLI codemod (packages/cli)

```gherkin
Feature: the upgraded output passes the consumer's import lint
  As the migration CLI
  I want the codemod output to pass oxlint `no-unused-vars`, `typescript/consistent-type-imports` (inline style) and
  `typescript/no-import-type-side-effects`, as the router's `pnpm lint` runs them
  So that the consumer's existing lint gate stays green

  @T-1390 @e2e:router
  Scenario: a router-shaped project upgrades with clean imports
    Given config.ts (RouterConfig service, readConfig, RouterSettings), metrics.ts (RouterLog with a static console layer),
      store.ts (Store service, Page), live.ts (`import { Store, type Page }` and `Layer.succeed(Store, ...)`),
      index.ts (`Layer.mergeAll(Layer.succeed(RouterConfig, settings), StoreLive, RouterLog.console)`) and temp.ts
      (`acquireUseRelease` whose use is a pipeline and whose release swallows with `Effect.ignore`)
    When the codemod runs over all files
    Then index.ts imports `{ readConfig, type RouterSettings }` and `{ routerLogConsole }`
    And live.ts imports `import type { Store, Page } from './store.ts'`
    And temp.ts imports no `orElse`
    And oxlint with the router's import rules reports nothing on the output

  @T-1390
  Scenario: a second run changes nothing
    Given the output of the first run
    When the codemod runs again
    Then every file is unchanged
```
