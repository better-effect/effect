# Correctness checks of the Effect editor tooling

This page maps the 29 upstream items of the group **correctness** to our rules. Each row has one disposition: `covered by` (a rule or a type of ours does the check), `platform/TS covers it`, `not needed` (our design has no such case), or `open` (a gap with an issue, named in the last column). The spec `packages/tools/repo-checks/test/lint/editor-tooling-correctness-repo.spec.ts` checks this table.

## Mapping

| Upstream item                 | Disposition           | Our mechanism or reason                                                                                                                | Follow-up |
| ----------------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| `anyUnknownInErrorContext`    | covered by            | `no-untyped-failure` reports an op whose failure type is `unknown` or `any` (DL-452)                                                   |           |
| `classSelfMismatch`           | covered by            | `no-name-class-mismatch` reports a class whose declared name differs from its own name                                                 |           |
| `duplicatePackage`            | not needed            | an op has no runtime brand, so two copies of core interoperate (DL-136)                                                                | #258      |
| `effectFnImplicitAny`         | platform/TS covers it | `noImplicitAny` in the strict tsconfig. Op bodies are plain functions with a contextual type                                           |           |
| `errorPayloadShadowsName`     | covered by            | the `NamedError` constructor type rejects a field called `name`                                                                        |           |
| `experimentalApiUsage`        | not needed            | experimental APIs live under an `experimental` subpath, so the import line shows it (DL-179)                                           |           |
| `floatingEffect`              | covered by            | `no-floating-op` reports an op run that nobody awaits                                                                                  |           |
| `floatingEffectInVitest`      | covered by            | `no-floating-op` applies in test files of users                                                                                        |           |
| `genericEffectServices`       | not needed            | deps is a plain object keyed by property name. There are no runtime service keys                                                       |           |
| `missingEffectContext`        | platform/TS covers it | the deps type of an op is checked by `run`, `provide` and `use`                                                                        |           |
| `missingEffectError`          | covered by            | `no-throw-in-op` offers a suggestion that returns the failure and declares its class in the op spec                                    |           |
| `missingLayerContext`         | not needed            | there is no layer. `wire` factories are typed and the deps type lists what is missing                                                  |           |
| `missingReturnYieldStar`      | covered by            | `no-fail-without-return` reports a failure that is built and not returned                                                              |           |
| `missingStarInYieldEffectGen` | not needed            | no generators (`no-generator-ops`)                                                                                                     |           |
| `nonObjectEffectServiceType`  | not needed            | deps members are typed by the op spec. There are no service classes                                                                    |           |
| `obsoleteMatchImport`         | not needed            | our API has no such construct. Code that still imports Effect is reported by `no-effect-import`                                        |           |
| `obsoleteSchemaImport`        | not needed            | our API has no such construct. Code that still imports Effect is reported by `no-effect-import`                                        |           |
| `outdatedApi`                 | covered by            | `no-renamed-api` rewrites an import of a renamed export                                                                                |           |
| `outdatedEffectCodegen`       | covered by            | `better-effect check` warns with `be/airlock-differs-from-template` when a generated airlock differs from the latest template (DL-130) |           |
| `overriddenSchemaConstructor` | not needed            | schemas are zod/mini values, not classes (DL-104)                                                                                      |           |
| `promiseInEffectSuccess`      | platform/TS covers it | `async` op bodies flatten nested promises. A returned op that nobody runs is reported by `no-floating-op`                              |           |
| `schemaClassMissingBrand`     | not needed            | no schema classes (zod/mini)                                                                                                           |           |
| `schemaClassObjectLiteral`    | not needed            | no schema classes (zod/mini)                                                                                                           |           |
| `schemaLiteralNonFinite`      | not needed            | literal schemas belong to the validator (zod/mini). We ship no literal constructor                                                     |           |
| `schemaOpaqueInstanceMember`  | not needed            | no schema classes (zod/mini)                                                                                                           |           |
| `unsafeEffectTypeAssertion`   | covered by            | `no-unsafe-type-assertion` (borrowed from typescript-eslint, in `strict-type-checked`) reports an `as` that narrows a type             |           |
| `unstableApiUsage`            | not needed            | one `experimental` subpath and no `unstable` marker (DL-179)                                                                           |           |
| `unsupportedServiceAccessors` | not needed            | deps members are plain async functions (DL-136). There are no accessors                                                                |           |
| `apiStabilityLeak`            | open                  | the API report does not check that a stable export exposes no experimental type                                                        | #3111     |
