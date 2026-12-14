# Coming from the Effect editor tooling

Effect ships a TypeScript language-service plugin and the same service inside TypeScript-Go. This page says, for each upstream feature that decides how checks are delivered, what better-effect does instead. The check groups of the upstream tools are mapped in the sections below, one section for each group.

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

## Platform-native preferences

Upstream prefers the library's own API over platform APIs. For us it flips: outside ops, the platform API is the right choice (DL-66). Inside an op, use the op context (`now`, `sleep`, `random`, `signal`), declared deps, airlocks and `config()`.

| Upstream item              | Disposition | Our rule or reason                                                                                                               | Follow-up |
| -------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------- | --------- |
| `abortControllerInEffect`  | covered by  | `forward-signal` (`unlinkedControllerSignal`, #2883, DL-458)                                                                     |           |
| `asyncFunction`            | not needed  | `async` functions are our op bodies (DL-66)                                                                                      |           |
| `cryptoRandomUUID`         | not needed  | outside ops the platform API is right (DL-66)                                                                                    |           |
| `cryptoRandomUUIDInEffect` | open        | `no-ambient-clock` will report it and name the `IdSource` dep (DL-454)                                                           | #2847     |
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
