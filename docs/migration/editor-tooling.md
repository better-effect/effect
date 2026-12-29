# Coming from the Effect editor tooling

Effect ships a TypeScript language-service plugin and the same service inside TypeScript-Go. This page says, for each upstream feature that decides how checks are delivered, what better-effect does instead. The check groups of the upstream tools are mapped in the sections below or on a page of their own.

Three groups have a page of their own: [correctness](./editor-tooling-correctness.md), [anti-patterns](./editor-tooling-anti-patterns.md), and [completions and quick info](./editor-tooling-completions.md).

## Editor setup

Open the repository in VS Code and accept the recommended extensions from `.vscode/extensions.json`: ESLint (`dbaeumer.vscode-eslint`) and oxlint (`oxc.oxc-vscode`). Both speak the language-server protocol, so the editor shows the findings that CI reports.

- The typed ESLint rules run on TypeScript 5.9.3, the compiler API that typescript-eslint uses.
- The compiler of record for type checking is TypeScript 7.0.2.
- No TypeScript language-service plugin is needed, and none is provided: TypeScript 7 does not load TypeScript 5 language-service plugins.

## Mapping

| Upstream item                        | Disposition | Our mechanism or reason                                                                                                                               | Follow-up |
| ------------------------------------ | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| TS language-service plugin (editor)  | not needed  | the editor shows findings through the ESLint and oxlint extensions (DL-365); #776 maps completions and quick info and adds no language-service plugin |           |
| `patch` (puts diagnostics into tsc)  | not needed  | we never patch `node_modules`; `tsc` stays stock                                                                                                      |           |
| CLI `diagnostics`                    | covered by  | `better-effect check --format=text\|json\|agent`                                                                                                      |           |
| CLI `quickfixes`                     | covered by  | `better-effect check --fix`                                                                                                                           |           |
| CLI `codegen`                        | open        | `check --fix` generators and `init` templates are not built yet                                                                                       | #493      |
| CLI `overview` / `layerinfo`         | not needed  | the source text and compiler errors already give the `wire` graph, so a command would print a second copy                                             | #2342     |
| CLI `setup` / `config`               | open        | `better-effect init` is not built yet                                                                                                                 | #564      |
| patched TS 7 compiler (`tsc` mode)   | not needed  | TypeScript 7 is the compiler of record and stays stock                                                                                                |           |
| patched `tsrs`                       | not needed  | not in our toolchain                                                                                                                                  |           |
| Oxlint type-aware rules              | open        | typed rules run in ESLint; moving them to oxlint needs a findings-parity measurement                                                                  | #2343     |
| vite-plus integration                | not needed  | not in our toolchain                                                                                                                                  |           |
| LSP-based linter                     | covered by  | the ESLint and oxlint editor extensions                                                                                                               |           |
| exit-code options per severity       | covered by  | the `strict` preset and `--max-warnings 0`                                                                                                            |           |
| comment directives to silence a rule | covered by  | lint disable comments; #337 makes them name the rule and give a reason                                                                                | #337      |

## Platform-native preferences

Upstream prefers the library's own API over platform APIs. For us it flips: outside ops, the platform API is the right choice (DL-66). Inside an op, use the op context (`now`, `sleep`, `random`, `signal`), declared deps, airlocks and `config()`.

| Upstream item              | Disposition | Our rule or reason                                                                                                               | Follow-up |
| -------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------- | --------- |
| `abortControllerInEffect`  | covered by  | `forward-signal` (`unlinkedControllerSignal`, #2883, DL-458)                                                                     |           |
| `asyncFunction`            | not needed  | `async` functions are our op bodies (DL-66)                                                                                      |           |
| `cryptoRandomUUID`         | not needed  | outside ops the platform API is right (DL-66)                                                                                    |           |
| `cryptoRandomUUIDInEffect` | covered by  | `no-ambient-clock` (`ambientUUID`); fix: the `IdSource` dep (DL-454)                                                             |           |
| `extendsNativeError`       | covered by  | `no-generic-error` (`platformErrorSubclass`, #2860, DL-457)                                                                      |           |
| `globalConsole`            | not needed  | apps may print outside ops                                                                                                       |           |
| `globalConsoleInEffect`    | covered by  | `no-ambient-deps` (`ambientDep`)                                                                                                 |           |
| `globalDate`               | not needed  | outside ops the platform clock is right (DL-66)                                                                                  |           |
| `globalDateInEffect`       | covered by  | `no-ambient-clock` (`ambientClock`)                                                                                              |           |
| `globalFetch`              | not needed  | `fetch` is the platform HTTP client                                                                                              |           |
| `globalFetchInEffect`      | open        | generic `no-raw-library-call` (DL-453)                                                                                           | #2842     |
| `globalJson`               | not needed  | outside ops the platform API is right                                                                                            |           |
| `globalJsonInEffect`       | open        | `no-raw-library-call` names `decodeJSON` / `encodeJSON` (DL-455)                                                                 | #2842     |
| `globalRandom`             | not needed  | outside ops the platform API is right                                                                                            |           |
| `globalRandomInEffect`     | covered by  | `no-ambient-clock` (`ambientClock`)                                                                                              |           |
| `globalTimers`             | not needed  | outside ops timers are fine; a timer that starts a run is `no-detached-work`                                                     |           |
| `globalTimersInEffect`     | covered by  | `no-ambient-clock` (`ambientClock`); a timer callback that starts a run: `no-detached-work` (`detachedWork`)                     |           |
| `instanceOfSchema`         | not needed  | schemas are values; `instanceof` on failures is `no-instanceof-failure`                                                          |           |
| `newPromise`               | covered by  | `new Promise` is the platform constructor; a dropped one inside an op is `no-orphan-promise` (`orphanPromise`, typed)            |           |
| `nodeBuiltinImport`        | not needed  | apps may use Node built-ins; the `node:` prefix and the web-only core are internal rules of this repository, not user presets    |           |
| `preferEffectArray`        | not needed  | native array methods are our API (DL-66); there is no helper set to prefer                                                       |           |
| `preferEffectRecord`       | covered by  | flipped: an npm helper where a built-in exists, for example lodash `cloneDeep`, is `no-platform-duplicate` (`platformDuplicate`) |           |
| `preferEffectString`       | not needed  | native string methods are our API (DL-66); there is no helper set to prefer                                                      |           |
| `preferSchemaOverJson`     | open        | same line as `globalJsonInEffect` (DL-455)                                                                                       | #2842     |
| `processEnv`               | not needed  | edges read env through `@better-effect/config` sources (DL-178)                                                                  |           |
| `processEnvInEffect`       | covered by  | `no-ambient-deps` (`ambientDep`); fix: `config()` (DL-178) or a dep                                                              |           |
| `promiseAllInEffect`       | covered by  | `no-promise-all-in-op` (`promiseCombinator`)                                                                                     |           |
| `promiseRaceInEffect`      | covered by  | `no-promise-all-in-op` (`promiseCombinator`)                                                                                     |           |
| `schemaSync`               | covered by  | `no-throwing-parse` (`throwingParse`, valibot `v.parse` in an op)                                                                |           |

## Style and simplification

Most rows of this group rewrite one Effect combinator into another. Our API has none of these combinators, so the rewrite does not apply, and each such row says so. Four rows are covered by a rule, and two open rows name the follow-up issue that carries their rule.

| Upstream item                                 | Disposition | Our rule or reason                                                                                                                 | Follow-up |
| --------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------- | --------- |
| `catchAllTagDispatchToCatchTag`               | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `catchAllToMapError`                          | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `catchChainToFirstSuccessOf`                  | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `catchConditionalRefailToCatchIf`             | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `catchDieToOrDie`                             | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `catchIfTagToCatchTag`                        | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `catchRefailToTapError`                       | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `catchTagToCatchReason`                       | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `catchToIgnore`                               | covered by  | `no-empty` (borrowed ESLint core rule, `error`, `allowEmptyCatch: false`) reports an empty `catch` block                           |           |
| `catchToOrElseSucceed`                        | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `effectMapFlatten`                            | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `effectMapVoid`                               | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `effectSucceedWithUndefined`                  | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `effectSucceedWithVoid`                       | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `failCauseToConstructor`                      | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `flatMapConditionalToFilterOrFail`            | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `flatMapIdentityToFlatten`                    | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `flatMapIgnoredParamToAndThen`                | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `flatMapMapToZipWith`                         | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `flatMapProvideServiceToProvideServiceEffect` | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `flatMapToMap`                                | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `flatMapToTap`                                | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `mapConstToAs`                                | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `mapMapErrorToMapBoth`                        | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `mapSomeCatchNoSuchElement`                   | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `mapSomeToAsSome`                             | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `matchBooleanToIsSuccess`                     | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `matchEffectToMapBoth`                        | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `matchEffectToMatch`                          | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `matchToResultOrOption`                       | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `onExitFailureToOnError`                      | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `optionMatchToFromOption`                     | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `preferSucceedSomeOrNone`                     | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `redundantMapError`                           | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `redundantOrDie`                              | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `resultMatchToFromResult`                     | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `runOfExitToRunExit`                          | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `suspendFailToFailSync`                       | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `syncToSucceed`                               | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `timeoutCatchTagToTimeoutOrElse`              | not needed  | `timeout` returns a typed `TimeoutLimitError` (DL-144) handled by `recover`; no separate combinator                                |           |
| `manualMetricTapToTrack`                      | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `allOfMapToForEach`                           | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `multipleCatchTag`                            | covered by  | one `recover` takes a map of failure names; three nested `recover` calls are `max-wrapper-depth` (`wrapperTooDeep`)                |           |
| `provideLayerSucceedToProvideService`         | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `provideMergeAllToArray`                      | not needed  | an Effect combinator rewrite; our API has no such combinator (DL-66, no pipe, no data-first pairs)                                 |           |
| `acquireReleaseDisposable`                    | open        | the borrowed `prefer-dispose` is planned (lint plan §4.3 #4) but not built yet; `resource` returns the value itself (DL-148, #255) | #335      |
| `deterministicKeys`                           | covered by  | `no-name-class-mismatch` (`tagMismatch`)                                                                                           |           |
| `effectDoNotation`                            | not needed  | no Do notation; plain `const` and `await`                                                                                          |           |
| `effectFnOpportunity`                         | not needed  | every op is built with `op(name)(body)`; there is no second form to prefer. A build without a name is `name-your-ops` (QG-02)      |           |
| `effectSleepZeroToYieldNow`                   | not needed  | DL-147: a sleep of 0 behaves like `setTimeout`; no separate yield API                                                              |           |
| `forLoopPushToForEach`                        | not needed  | JS-first (DL-66): a `for…of` loop that builds an array is the plain form                                                           |           |
| `importFromBarrel`                            | not needed  | the `exports` map of each package names the paths that can be imported; docs show named imports from the package root              |           |
| `missedPipeableOpportunity`                   | not needed  | `no-pipe-chains` (row 44): ops are written as named steps                                                                          |           |
| `missingConcurrencyOption`                    | not needed  | `explicit-concurrency` was rejected (DL-59, plan §3.2b)                                                                            |           |
| `missingEffectServiceDependency`              | not needed  | the compiler checks the deps type of the `wire` factory (S-wire)                                                                   |           |
| `missingPipeableSignature`                    | not needed  | one call shape per export, no data-first/data-last pairs (plan §3.4 API check)                                                     |           |
| `nestedEffectGenYield`                        | not needed  | no generators                                                                                                                      |           |
| `newSchemaClass`                              | not needed  | no schema classes (zod/mini)                                                                                                       |           |
| `preferBarrelImport`                          | not needed  | same as `importFromBarrel`: there is no setting that switches between module and package-root imports                              |           |
| `preferNamespaceImport`                       | not needed  | our docs and examples use named imports; there is no setting that flips them                                                       |           |
| `preferSchemaTaggedError`                     | not needed  | errors are `NamedError` classes (DL-58); `no-underscore-tag` (row 58)                                                              |           |
| `preferSchemaTypeProperty`                    | not needed  | schema types come from the validator (`z.infer`)                                                                                   |           |
| `preferTypedSchemaDecoder`                    | not needed  | `decode(schema)` is one typed function (G2 §5.1)                                                                                   |           |
| `raceFirstWithSleepToTimeout`                 | open        | new rule `no-race-with-sleep` names `timeout` (DL-465)                                                                             | #2900     |
| `redundantSchemaTagIdentifier`                | not needed  | no `_tag` (DL-58)                                                                                                                  |           |
| `schemaNumber`                                | not needed  | validator concern (zod/mini)                                                                                                       |           |
| `schemaStructWithTag`                         | not needed  | no `_tag`; data unions use `kind` (`no-tag-on-data`, row 10)                                                                       |           |
| `schemaUnionOfLiterals`                       | not needed  | validator concern (zod/mini)                                                                                                       |           |
| `serviceNotAsClass`                           | not needed  | deps are plain objects; no service classes                                                                                         |           |
| `sqlTaggedRowTypeToSqlSchema`                 | not needed  | SQL goes through user-owned airlocks (DL-05, DL-134)                                                                               |           |
| `strictBooleanExpressions`                    | covered by  | `strict-boolean-expressions` (borrowed, `error` in the strict-type-checked preset, DL-464) reports a condition that is not boolean |           |
| `typeUnionToSchemaUnion`                      | not needed  | validator concern (zod/mini)                                                                                                       |           |
| `unnecessaryArrowBlock`                       | not needed  | `arrow-body-style` is not borrowed (DL-464)                                                                                        |           |
| `unnecessaryEffectGen`                        | not needed  | no generators                                                                                                                      |           |
| `unnecessaryFailYieldableError`               | not needed  | no yieldable errors; `return fail(e)` (row 5)                                                                                      |           |
| `unnecessaryPipe`                             | not needed  | no package exports `pipe` (DL-465)                                                                                                 |           |
| `unnecessaryPipeChain`                        | not needed  | no package exports `pipe` (DL-465)                                                                                                 |           |
| `unnecessaryTypeofType`                       | not needed  | validator concern; our types are named exports                                                                                     |           |
| `yieldInCallArgument`                         | not needed  | no generators                                                                                                                      |           |

## Refactors and code generators

Upstream refactors move code between forms of one library; our target form is an op over an `async` body, and most rows ask for a form that we do not have.

| Upstream item                                        | Disposition | Our rule or reason                                                                                                                                                                                           | Follow-up |
| ---------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------- |
| `asyncAwaitToGen`                                    | open        | nothing rewrites a plain `async` function into `op('name')(async (ctx) => …)` today: the adopt path of `upgrade` only reports (#369, read-only) and `no-io-outside-op` runs in this repository only (DL-484) | #3693     |
| `asyncAwaitToGenTryPromise`                          | open        | same gap as `asyncAwaitToGen`; once the function is an op, `no-raw-library-call` reports the awaited library promise and #493 writes a missing `NamedError` class                                            | #3693     |
| `asyncAwaitToFn`                                     | open        | same gap as `asyncAwaitToGen` (one target form for us)                                                                                                                                                       | #3693     |
| `asyncAwaitToFnTryPromise`                           | open        | same gap as `asyncAwaitToGenTryPromise`                                                                                                                                                                      | #3693     |
| `debugPerformance`                                   | not needed  | a debugging aid of their tool; the live ops view of DL-161 (built by #466 and #693) is our way to see running ops                                                                                            |           |
| `effectGenToFn`                                      | not needed  | no generators (`no-generator-ops`)                                                                                                                                                                           |           |
| `functionToArrow`                                    | not needed  | TypeScript's own editor refactor does it                                                                                                                                                                     |           |
| `layerMagic`                                         | not needed  | `wire` resolves factories in dependency order, so nobody composes layers by hand                                                                                                                             |           |
| `makeSchemaOpaque`                                   | not needed  | a validator concern (zod/mini brands)                                                                                                                                                                        |           |
| `makeSchemaOpaqueWithNs`                             | not needed  | no namespaces: `erasableSyntaxOnly` is on in `tsconfig.base.json`                                                                                                                                            |           |
| `pipeableToDatafirst`                                | not needed  | one call shape for each export; no pipe (DL-392)                                                                                                                                                             |           |
| `removeUnnecessaryEffectGen`                         | not needed  | no generators (`no-generator-ops`)                                                                                                                                                                           |           |
| `structuralTypeToSchema`                             | not needed  | the schema is the source and the type comes from it with `z.infer`; writing a schema for an existing type is a one-time step, so we ship no generator (#4471)                                                |           |
| `toggleLazyConst`                                    | not needed  | an op body already runs only when `run` starts it (QG-02)                                                                                                                                                    |           |
| `togglePipeStyle`                                    | not needed  | no pipe (DL-392)                                                                                                                                                                                             |           |
| `toggleReturnTypeAnnotation`                         | not needed  | TypeScript's built-in refactors do it                                                                                                                                                                        |           |
| `toggleTypeAnnotation`                               | not needed  | TypeScript's built-in refactors do it                                                                                                                                                                        |           |
| `typeToEffectSchema`                                 | not needed  | same reason as `structuralTypeToSchema`                                                                                                                                                                      |           |
| `typeToEffectSchemaClass`                            | not needed  | no schema classes; the plain-schema case is `structuralTypeToSchema`                                                                                                                                         |           |
| `wrapWithEffectGen`                                  | not needed  | no generators (`no-generator-ops`)                                                                                                                                                                           |           |
| `wrapWithPipe`                                       | not needed  | no pipe (DL-392)                                                                                                                                                                                             |           |
| `writeTagClassAccessors`                             | not needed  | no service classes: deps are plain objects                                                                                                                                                                   |           |
| `function calls to pipe (LS list)`                   | not needed  | no pipe (DL-392)                                                                                                                                                                                             |           |
| `service class to tag with static layer (LS list)`   | not needed  | no service classes or layers                                                                                                                                                                                 |           |
| `codegen: annotate exported constants (LS)`          | not needed  | TypeScript's quick fix adds the annotation, and the API report (DL-173) lists each public export with its type                                                                                               |           |
| `codegen: service accessors (LS)`                    | not needed  | no service classes                                                                                                                                                                                           |           |
| `codegen: type to schema (LS)`                       | not needed  | same reason as `structuralTypeToSchema`                                                                                                                                                                      |           |
| `misc: renaming a class renames its identifier (LS)` | covered by  | `no-name-class-mismatch` (`tagMismatch`): after a class is renamed, its `NamedError` string differs, and the suggestion `renameTag` sets the string to the new name                                          |           |
