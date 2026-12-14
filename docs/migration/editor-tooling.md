# Coming from the Effect editor tooling

Effect ships a TypeScript language-service plugin and the same service inside TypeScript-Go. This page says, for each upstream feature that decides how checks are delivered, what better-effect does instead. The checks themselves are mapped in the rule catalogue.

## Editor setup

Open the repository in VS Code and accept the recommended extensions from `.vscode/extensions.json`: ESLint (`dbaeumer.vscode-eslint`) and oxlint (`oxc.oxc-vscode`). Both speak the language-server protocol, so the editor shows the findings that CI reports.

- The typed ESLint rules run on TypeScript 5.9.3, the compiler API that typescript-eslint uses.
- The compiler of record for type checking is TypeScript 7.0.2.
- No TypeScript language-service plugin is needed, and none is provided: TypeScript 7 does not load TypeScript 5 language-service plugins.

## Mapping

| Upstream item                        | Disposition | Our mechanism or reason                                                                                                 | Follow-up |
| ------------------------------------ | ----------- | ----------------------------------------------------------------------------------------------------------------------- | --------- |
| TS language-service plugin (editor)  | not needed  | the editor shows findings through the ESLint and oxlint extensions (owner decision DL-365); a plugin is tracked in #776 | #776      |
| `patch` (puts diagnostics into tsc)  | not needed  | we never patch `node_modules`; `tsc` stays stock                                                                        |           |
| CLI `diagnostics`                    | covered by  | `better-effect check --format=text\|json\|agent`                                                                        |           |
| CLI `quickfixes`                     | covered by  | `better-effect check --fix`                                                                                             |           |
| CLI `codegen`                        | open        | `check --fix` generators and `init` templates are not built yet                                                         | #493      |
| CLI `overview` / `layerinfo`         | open        | the `wire` graph is not a command yet                                                                                   | #2342     |
| CLI `setup` / `config`               | open        | `better-effect init` is not built yet                                                                                   | #564      |
| patched TS 7 compiler (`tsc` mode)   | not needed  | TypeScript 7 is the compiler of record and stays stock                                                                  |           |
| patched `tsrs`                       | not needed  | not in our toolchain                                                                                                    |           |
| Oxlint type-aware rules              | open        | typed rules run in ESLint; moving them to oxlint needs a findings-parity measurement                                    | #2343     |
| vite-plus integration                | not needed  | not in our toolchain                                                                                                    |           |
| LSP-based linter                     | covered by  | the ESLint and oxlint editor extensions                                                                                 |           |
| exit-code options per severity       | covered by  | the `strict` preset and `--max-warnings 0`                                                                              |           |
| comment directives to silence a rule | covered by  | lint disable comments; #337 makes them name the rule and give a reason                                                  | #337      |

## Style and simplification

Most items rewrite one Effect combinator into another, and our API has none of those combinators.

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
| `strictBooleanExpressions`                    | open        | `strict-boolean-expressions` joins the borrowed `strict-type-checked` list with the repository options (DL-464)                    | #2898     |
| `typeUnionToSchemaUnion`                      | not needed  | validator concern (zod/mini)                                                                                                       |           |
| `unnecessaryArrowBlock`                       | not needed  | `arrow-body-style` is not borrowed (DL-464)                                                                                        |           |
| `unnecessaryEffectGen`                        | not needed  | no generators                                                                                                                      |           |
| `unnecessaryFailYieldableError`               | not needed  | no yieldable errors; `return fail(e)` (row 5)                                                                                      |           |
| `unnecessaryPipe`                             | not needed  | no package exports `pipe` (DL-465)                                                                                                 |           |
| `unnecessaryPipeChain`                        | not needed  | no package exports `pipe` (DL-465)                                                                                                 |           |
| `unnecessaryTypeofType`                       | not needed  | validator concern; our types are named exports                                                                                     |           |
| `yieldInCallArgument`                         | not needed  | no generators                                                                                                                      |           |
