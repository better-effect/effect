## 🎯 What
`upgrade` stops generating `airlocks/main.ts` and rewrites `NodeRuntime.runMain(program, options)` to `runMain(op, { deps, … })` imported from `@better-effect/core` ([owner decision DL-325](https://github.com/better-effect/effect/issues/2091)). The `exitCode` `switch` from Effect's error metadata is the work of #499 ([owner desk note](https://github.com/better-effect/effect/issues/499), 5 Dec).

## 🧠 Why
DL-325 moves `runMain` into the library. A generated copy in each project is no longer needed. The person who needs this is a developer who runs `upgrade` on a Node service: the entry file must use the library function, and no copy of it may appear in the project.

## ✅ Done when
1. No command writes `airlocks/main.ts`, and the template `packages/cli/src/templates/main.ts` and its spec are removed.
2. A migrate fixture with `NodeRuntime.runMain` rewrites to the core import with the matching options.
3. The migration report lists the rewrite.

## 🔗 Dependencies
**Depends on:** #2089, #3441, #4196 (all closed). **Related:** #499, #291, #1435, #2360, #4040, #4175. **Spec / Decision:** DL-325, DL-613 ([answer to Q522](https://github.com/better-effect/effect/issues/2090#issuecomment-8147092727)), DL-240, DL-294.

Folds #3504

## 🛠️ Plan
**Base:** `53c0a9a2ccad94916e4f14f0ec53d1692cfbc4fa`

RED adds four spec files. The other tests of this plan are on the branch, frozen at `54b61a4777d944d0f5c1b239648d7edde7e06471`, and do not change.

The long texts are in three comments: [the two shapes specs](https://github.com/better-effect/effect/issues/2090#issuecomment-8155429403), [the four handler files](https://github.com/better-effect/effect/issues/2090#issuecomment-8155431103), and [the factory comment]({{url:1}}) with the fifth handler file, the edits and the two factory specs. Where the third comment edits a file of the second, the third wins.

### Scope
1. **No `init` command exists.** `upgrade` writes a template from `packages/cli/src/generate.ts` when a migrated file imports it. Criterion 1 is therefore "the template is gone and nothing writes the file".
2. **The `exitCode` switch is out of scope.** #499 owns it. This PR writes no `exitCode`.
3. **The new handler is called from `packages/lint/src/rules/migrate-run/provide-calls.ts`**, not from `packages/lint/src/rules/migrate-run.ts`. The check that decides whether a call is the operand of a runner (`isRunnerOperand`) is there, and it must know `runMain` too.
4. **`packages/lint/src/mapping.ts` does not change.** The frozen `packages/lint/test/mapping-table.spec.ts` accepts in `introduces` only the names of `KNOWN_NAMES`, so the new row leaves `introduces` out.
5. **Gaps** (Bun and Deno runtimes, two calls in one file, one report key, spec text) are #2360.
6. **A list of layers for `run` and `provide`** is {{issue:layer-list}}. This plan covers only the direct form inside `runMain`.

### The doc blocks of `packages/lint/src/mapping/site-keys.ts`
GREEN touches this file. The doc blocks of `MESSAGE_KEYS` and `MESSAGE_KEY_WINS` link to pages that do not exist, so `see-link-resolves` fails.

**The fix is to delete the two doc blocks. Do not create the pages.**
- Both names left the root entry of the package and are exported only from `@better-effect/lint/internal`.
- `tools/scripts/doc-pages.ts` renders the root entry only. `[DP-26]` of `tools/scripts/test/doc-pages-current.spec.ts` fails on a page in `packages/lint/docs/` that the generator does not make.
- `PUBLIC_ENTRIES` lists only `packages/lint/src/lint.plugin.ts` for this package, so neither name is a public export by `ai-sdlc/repository/knowledge/code.md`.
- Main already has this form: `PLUGIN_PREFIX` and `PresetRules` in `packages/lint/src/presets.ts` have the same export path and no doc block.
- Removing only the `@see` line does not work: `no-comments` then reports the shape of the block.

### Acceptance criteria
| # | Given | When | Then | Cases |
| --- | --- | --- | --- | --- |
| 1 | a project file that imports `../airlocks/main.ts` | `upgrade` generates the templates | no file is written, and `TEMPLATES` has no key `airlocks/main.ts` | `NM-01`, `NM-02`, `TR-13` |
| 2 | `NodeRuntime.runMain(Effect.provide(program, layer))` | the codemod runs | the call uses core `runMain` with the layer in `deps`; a layer that is a factory map is built with `wire`, and the entry file type-checks and runs; the import comes from `@better-effect/core`; a form with no safe rewrite gets one report and keeps its text | `RMC-10`…`26`, `30`, `33`…`79`, `84`…`149`, `160`…`162`, `182`…`206`, `212`…`214`, `216`, `217`, `220`…`232`, `237`, `240`…`244` |
| 3 | a project with a rewritten `NodeRuntime.runMain` call | `upgrade` writes the report | `report.json` holds an entry with `from.module` equal to `NodeRuntime.runMain` | `RMC-32`, `[MS-05]`, `[FM-08]`, the site-key guard |
| 4 | a project file that imports only `airlocks/unknown.ts`, and a file with calls that only look like `NodeRuntime.runMain`, or a `runMain` call that needs no build | `upgrade` generates the templates and runs the codemod | it writes `airlocks/unknown.ts`, as before; the calls keep their text and get no report of this rule | `NM-03`, `RMC-01`…`04`, `80`…`83`, `150`, `151`, `170`…`181`, `210`, `211`, `215`, `233`…`236`, `238`, all `[regression]` |
| 5 | the completed change with its regenerated files | `pnpm check` runs | every repository gate passes | the whole check |

### Behaviour
| Input | Output | Case |
| --- | --- | --- |
| `NodeRuntime.runMain(program)` | `runMain(program)`; the `NodeRuntime` import goes when it has no other use | `RMC-10`, `14`, `17` |
| `NodeRuntime.runMain(Effect.provide(program, layer))`, the layer is plain deps or unknown to the rule | `runMain(program, { deps: layer })`, one report | `RMC-11`, `243` |
| the same call, the layer is a factory map or becomes one in a later pass | first `runMain(program, { deps: layer })`; the next pass builds the map, as the row below says | `RMC-221`, `222`, `240`…`242` |
| core `runMain(program, { deps: map })`, with a literal map, a `const`, a call of a local function, an import named in `factoryMapImports`, or the short form `{ deps }` | `autoRunFactoryDeps`: `runMain(op<…>('<file>_L<line>')(async ({ use }) => use(provide(program, await use(wire(map, { onBuildFailure: 'keep' }))))))`; the other options stay | `RMC-220`, `223`…`226`, `237` |
| core `runMain` with a map that cannot be built in place: a comma expression as the program, a condition, a type assertion on the map, a spread in the options | report `fallbackRunMain`, no fix | `RMC-227`…`230` |
| core `runMain` with a map, and the program is still an `Effect.gen` | report `autoRunFactoryDeps`, no fix in this pass | `RMC-231` |
| `NodeRuntime.runMain(Effect.provide(program, [one, two]))` | report `fallbackRunMain`, no fix | `RMC-232` |
| `NodeRuntime.runMain(program.pipe(Effect.provide(layer)))`, the layer becomes a factory map | `runMain` of an op that builds the map with `wire` | `RMC-244` |
| `runMain` with plain deps, `runMain` of a project, a parameter named `runMain`, a map that `wire` builds already, an imported value with no hint | nothing | `RMC-233`…`236`, `238` |
| option `disableErrorReporting: true` / `false` | `report: false` / nothing | `RMC-12`, `13` |
| `program.pipe(stage, NodeRuntime.runMain)` | `NodeRuntime.runMain(program.pipe(stage))`, and the import stays; the next pass rewrites the call | `RMC-25`, `129`, `197` |
| `pipe(program, NodeRuntime.runMain)`, also as `Fx.pipe`, `Fx['pipe']` and `Fx.Function.pipe` of Effect | `NodeRuntime.runMain(program)`, and the import stays; the next pass rewrites the call | `RMC-26`, `128`, `130`, `203`, `204` |
| `pipe(...steps, NodeRuntime.runMain)` | `NodeRuntime.runMain(pipe(...steps))` | `RMC-67` |
| `import { runMain as start } from '@effect/platform-node/NodeRuntime'` | same rewrite | `RMC-15` |
| a namespace import of `@effect/platform-node/NodeRuntime` | same rewrite | `RMC-18` |
| `Platform.NodeRuntime.runMain(program)`, with a namespace import of the package | same rewrite | `RMC-148` |
| `!`, `as`, `satisfies` or an optional member on the callee, on `NodeRuntime` or on a string key | same result as the plain form | `RMC-140`…`144`, `147`, `149`, `198`…`202` |
| a direct import of `runMain` with no alias | `runMainOp(program)` | `RMC-19` |
| a default import beside `NodeRuntime` | the default import stays and the file parses | `RMC-90`…`93`, `161` |
| a comma expression as program, layer, receiver, input or stage | it keeps its parentheses and stays one value | `RMC-60`…`66`, `33`, `34` |
| a returned call whose argument is shown to be a program | same rewrite | `RMC-51`, `112`…`116` |
| a returned call with any other argument, also a name that the file does not declare | report `fallbackRunMain`, no fix, and the import stays | `RMC-49`, `100`…`110`, `126`, `182`…`186`, `37`…`39`, `212` |
| a dropped call whose argument is an options object | report `fallbackRunMain`, no fix | `RMC-111` |
| another option, a value that is not a literal, a spread, no argument | report `fallbackRunMain`, no fix | `RMC-20`…`22`, `86` |
| the curried form, with any options expression | report `fallbackRunMain`, no fix, and the import stays | `RMC-23`, `40`…`44`, `47`, `48`, `140`…`146`, `198`…`201`, `35` |
| the result is used as a value: a pipe step, a `const`, also for a pipe | report `fallbackRunMain`, no fix | `RMC-45`, `46`, `124`, `125` |
| the result decides a branch: the left of `&&`, `\|\|` or `??`, or the test of a condition, also for a pipe | report `fallbackRunMain`, no fix | `RMC-187`…`192`, `213`, `214` |
| the call is the right of a logical operator or a branch of a condition, and the result is dropped | same rewrite | `RMC-52`, `53`, `193` |
| an optional pipe that can skip the run, or a pipe on `this` or `super` | report `fallbackRunMain`, no fix | `RMC-70`, `127`, `202`, `205` |
| core `runMain` cannot be called at that place: the file imports it as a type only, or a parameter hides it; for a direct call and for a pipe | report `fallbackRunMain`, no fix, and the pipe and the imports stay | `RMC-79`, `87`, `88`, `120`…`123`, `194`…`196`, `36`, `160`, `162`, `216`, `217` |
| an operand that another rule still has to convert | report `pendingInner`, no fix | `RMC-24` |
| a local or shadowed name, another package, another member, a local `pipe` | nothing | `RMC-01`…`04`, `80`…`83`, `150`, `151` |
| a `pipe` of a project: a namespace import, a local object, a local class, a namespace block, or a parameter that hides the Effect namespace | nothing | `RMC-170`…`177`, `210`, `211` |
| a local value beside a type import with the same name | nothing | `RMC-178`…`180`, `215` |
| a member that is read through a variable: `NodeRuntime[key](program)` | nothing | `RMC-181` |

Sources: `@effect/platform-node` (`RMC-10`) and `@effect/platform-node-shared` (`RMC-16`, `146`).

**When a call is rewritten.** The rule looks at three things: what happens to the result, what the argument is, and whether the name of core `runMain` can be called at that place.

| The result | The argument is a program | The argument is an options object | The rule cannot tell |
| --- | --- | --- | --- |
| dropped: the call ends in an expression statement | rewrite | report | rewrite: a runner that nobody calls does nothing, so the argument is a program |
| returned: a `return` or an arrow body | rewrite | report | report |
| used in another way, or it decides a branch | report | report | report |

The argument is a program when it is:
- a use of `Effect`, but not of an `Effect.run…` member;
- a call that starts with `op` or `provide` of a `@better-effect` package;
- a program that is piped only through uses of `Effect`;
- a `const` name of one of these, or a condition or a comma expression that ends in them;
- the first of two arguments: only the direct form takes options after the program.

An object literal is an options object, also behind a `const` name, or in one branch of a condition. Everything else is "cannot tell": a name that the file does not declare, `undefined`, a parameter, an import, a destructured name, a `let`, the result of a project function.

**When a map is built.** `Layer.succeed(…)` in a `const` becomes a factory map, a record of functions. The deps of `runMain` must hold the built services. The check looks at the finished core call and not at `NodeRuntime.runMain`, because the layer can become a map one pass after the call was rewritten. The codemod runs its passes until nothing changes, so one check covers both orders.

### Syntax shapes
| # | Line of `ai-sdlc/repository/knowledge/planning.md` | Cases, or the reason |
| --- | --- | --- |
| 1 | Import | named `RMC-10`; renamed `15`, `72`; namespace of the subpath `18`, `42`; namespace of the package `145`, `146`, `148`; default beside a named or a namespace import `90`…`93`; subpath `15`, `18`, `19`; another module `03`, `151`; type-only `178`, `180`, `215`; inline type `179`. The `pipe` function: named `26`, namespace `130`, `203`, `204`, a project module `83`, `170`…`172`. Core `runMain`: another module `234`. The map: imported `224`, `238`, `241`. Nested object: `NodeRuntime` is itself that form (`10`) |
| 2 | Shadowing | parameter `02`, `150`; `const` `01`, `178`…`180`; `var` in a nested block `81`; `enum` `82`; namespace block `177`. The Effect namespace: `173`. The written name: `19`, `76`…`79`; for a pipe `194`…`196`, `216`, `217`; for a finished call `235` |
| 3 | Nesting | twice in one statement `53`; a deeper parent `51`, `52`, `192`. A call inside another call is a used result (`45`) |
| 4 | Type position | `typeof` `73`. `NodeRuntime` holds no class or interface that a type can extend |
| 5 | Wrappers | on the argument: parentheses `43` and `packages/lint/test/hostile-variants.spec.ts`; `as` `44`, `84`; `!` `84`. On the result: `as` `47`. On the callee: `!` `140`, `142`; `as` `143`, `147`; `satisfies` `144`; optional member `149`. On `NodeRuntime`: `!` `141`. On a string key: `as const` `198`, `199`, `202`; `!` `200`; `satisfies` `201`. On the pipe: optional chain `70`, `127`, `202`; `as` on the last step `128`. On the map: `as` `229`; a condition `228` |
| 6 | Use | `X['name']` `71`, `129`, `146`, `172`, `203`; template key `206`; a key in a variable `181`; result kept in a `const` `46`, `124`, `125`; result that decides a branch `187`…`192`; second export `74`; `typeof` `73`; short form of the option `237`. `runMain` as a plain value (`const start = NodeRuntime.runMain`) is no call: this rule leaves it, its import stays, and the row of the package in `packages/lint/src/mapping/subpath-fates.ts` covers that import. `new` and assignment: `runMain` is a function in a read-only module object |
| 7 | Text | a string and a comment `80`; a comment in the call `75`; a brace in a comment of the import `91`. The fix copies operands as text, so a quote inside a string does not matter |
| 8 | Second pass | the harness runs each final output again; a file converted in part `78`; a map that is built already `236`; each case of the CLI specs runs the whole codemod twice |
| 9 | Empty and broken values | no argument `86`; empty options `85`; wrong options `20`, `21`; spread `22`, `230`; `undefined` `183`; two names that point at each other `107` |
| 10 | Types | the rule reads no types |
| fix | Automatic fix | comment in the range `75`, `91`; names in outer and inner scopes `76`, `77`, `79`, `194`…`197`, `216`, `217`; next line that starts with `(` `48`; type-only import `36`, `87`, `88`, `120`…`123`, `160`, `162`. No type is replaced |
| cli | `runCodemod` before the repair loop | `RMC-30`, `33`, `34` (type-checked), `35`…`39`, `160`…`162`, `210`…`217`, `240`…`244` (type-checked and run) |
| pair | One report for one place | `Effect.provide` inside `runMain`: `RMC-11` |

### RED: the files
RED writes four files, and red review reviews them. Two come from [the comment with the shapes specs](https://github.com/better-effect/effect/issues/2090#issuecomment-8155429403), and two from [the factory comment]({{url:1}}). The precondition is the branch at `54b61a4777d944d0f5c1b239648d7edde7e06471` with main merged. No backbone and no stub: the specs import only what exists. No `src` file changes.

Expected at RED, from reading the code: every `invalid` case of the two rule specs, `RMC-33`, `RMC-34`, `RMC-161` and `RMC-240`…`244` fail on an assertion. The cases with `[regression]` in the title pass.

### packages/lint/test/rules/migrate-run-main-shapes.spec.ts (new)
- Who: RED writes it; red review reviews it.
- What: `RMC-40`…`53`, `60`…`67`, `70`…`88`, `90`…`93`, `100`…`116`, `120`…`130`, `140`…`151`, `170`…`206`, each on ESLint and Oxlint.
- Where: project `lint`; it imports the test harness, `migrateRunRule` and `keepingComments`.
- When: first commit of this RED round.
- Why: criteria 2 and 4; the findings of plan review rounds 6, 7 and 8 and the table "Syntax shapes".
- How: copy "The rule spec" of [the comment with the shapes specs](https://github.com/better-effect/effect/issues/2090#issuecomment-8155429403). It wraps the rule in `keepingComments`, as `packages/lint/src/rules/index.ts` does for each `migrate-` rule. Without it, `RMC-75` and `RMC-91` test a rule that no user runs.

### packages/cli/test/codemod-run-main-shapes.spec.ts (new)
- Who: RED writes it; red review reviews it.
- What: `RMC-33`…`39`, `RMC-160`…`162`, `RMC-210`…`217`.
- Where: project `cli`; it uses the helpers of `packages/cli/test/support/project.ts`.
- When: the same commit.
- Why: criteria 2 and 4. A rule spec does not show that the fix of another rule overlaps the edit, or that the text type-checks.
- How: copy "The CLI spec" of [the comment with the shapes specs](https://github.com/better-effect/effect/issues/2090#issuecomment-8155429403).

### packages/lint/test/rules/migrate-run-main-factory.spec.ts (new)
- Who: RED writes it; red review reviews it.
- What: `RMC-220`…`238`, each on ESLint and Oxlint.
- Where: project `lint`; the same imports as the shapes spec.
- When: the same commit.
- Why: criteria 2 and 4; the finding of plan review round 9 (its cases Q0 to Q5).
- How: copy it from [the factory comment]({{url:1}}). Each case has the filename `src/sample.ts`, because the name of the new op holds the file and the line.

### packages/cli/test/codemod-run-main-factory.spec.ts (new)
- Who: RED writes it; red review reviews it.
- What: `RMC-240`…`244`: a layer in a `const`, imported, merged, inline, and in a pipe.
- Where: project `cli`; it uses the helpers of `packages/cli/test/support/project.ts`, with the packages `core` and `wire` linked.
- When: the same commit.
- Why: criterion 2; the finding of plan review round 9 (its cases P1 to P5). Only the whole codemod shows the order of the passes, and only a run shows that the program gets the service.
- How: copy it from [the factory comment]({{url:1}}). Each case runs the codemod twice, compares the texts, type-checks the project and runs `src/main.ts`, which must print `label=main`.

### GREEN: the files
All blocks: GREEN makes the change and code review reviews it. The precondition is the new frozen commit of RED. No new dependency.

GREEN has saved work on `origin/wip/2090`. Use it, with two corrections:
1. the doc blocks of `packages/lint/src/mapping/site-keys.ts`;
2. the whole handler: remove the saved `packages/lint/src/rules/migrate-run/run-main-calls.ts` and each helper file that only it imports. Take the four files of [the comment with the handler](https://github.com/better-effect/effect/issues/2090#issuecomment-8155431103), then make the edits and add the fifth file of [the factory comment]({{url:1}}). An older comment on this issue holds three files of round 8: do not use it.

### packages/lint/src/mapping/site-keys.ts
- What: two new keys, and the two doc blocks go.
- Why: criterion 3. An alias or a pipe form does not name the row in its text.
- How: add `'migrate-run/autoRunMain': 'NodeRuntime.runMain'` and `'migrate-run/fallbackRunMain': 'NodeRuntime.runMain'` to `MESSAGE_KEYS`. Delete the whole `/** … */` block above `MESSAGE_KEYS` and the one above `MESSAGE_KEY_WINS`. The entries of `MESSAGE_KEY_WINS` do not change: `packages/lint/test/run-provide-site-key.spec.ts` pins them.

### packages/lint/src/rules/migrate-run/run-main-names.ts (new)
- What: `runMainLocal(context, callee)`, `canCallAt(context, node, name)`, `importedRoot`, `memberNameOf`, `bareExpression` and `RUN_MAIN_EXPORT`.
- Why: criteria 2 and 4. One place decides which name is `runMain`, and whether the core name can be called.
- How: copy it from [the comment with the handler](https://github.com/better-effect/effect/issues/2090#issuecomment-8155431103). Points that a change must keep:
  1. A name counts only when `importedNames` gives an accepted source, the import is not type-only, and `resolvesToImport` is true.
  2. `bareExpression` removes type syntax and the optional chain from the callee, from its object and from a computed key.
  3. `canCallAt` is true for a name that the file does not declare yet: `migrate-imports` adds that import.

### packages/lint/src/rules/migrate-run/run-main-pipes.ts (new)
- What: `pipePartsOf(context, call)`: the input and the stages of a pipe, or nothing when the `pipe` belongs to the project.
- Why: criterion 4. A call of a project function must keep its text.
- How: copy it from [the comment with the handler](https://github.com/better-effect/effect/issues/2090#issuecomment-8155431103). Points that a change must keep:
  1. The function form counts only for `pipe` of `effect` or `effect/Function`, by name or through a namespace.
  2. `hasOwnPipe` refuses a method call on a namespace import, on a name that hides one, on a local object literal, on an instance or a static of a local class that defines `pipe`, and on a namespace block or an enum.
  3. Each other receiver counts as a program that is piped.

### packages/lint/src/rules/migrate-run/run-main-values.ts (new)
- What: `programKinds(context, state)`: is a value a program, an options object or unknown. It also exports `branchesOf`.
- Why: criterion 2. A returned runner must not become a call that returns nothing.
- How: copy it from [the comment with the handler](https://github.com/better-effect/effect/issues/2090#issuecomment-8155431103), and write `export` before `function branchesOf`. The rules are under "When a call is rewritten". Each module-level `Set` has the written type `ReadonlySet<…>`, not an alias: `local/no-module-state` does not see through an alias.

### packages/lint/src/rules/migrate-run/run-main-calls.ts (new)
- What: `runMainCheck(env)`: the check and its edits.
- Why: criterion 2, the rewrite.
- How: copy it from [the comment with the handler](https://github.com/better-effect/effect/issues/2090#issuecomment-8155431103), then make the three edits of [the factory comment]({{url:1}}). Points that a change must keep:
  1. `canRewrite` runs before each edit, for a direct call and for a pipe. It joins `isSafeUse` and `canCallAt`.
  2. `endOfUse` looks at the place of the value in each parent: the left of a logical operator and the test of a condition stop the rewrite.
  3. `groupedText` writes each program, layer, receiver, input and stage. It keeps the parentheses of a comma expression.
  4. When the specifier has one reference, `specifierCut` removes it. For a lone named import beside a default import it replaces the text up to the module string. For each other form it calls `importRemoval` of `packages/lint/src/rules/no-platform-duplicate/edits.ts`, which does not change.
  5. `isLayerList` stops the rewrite when the layer is an array literal.
  6. Each function stays at complexity 10 or less.

### packages/lint/src/rules/migrate-run/run-main-factory.ts (new)
- What: `mainFactoryCallOf(env, record)`: the program, the map and the other options of a core `runMain` call whose `deps` hold a factory map, and whether the map can be built in place.
- Why: criterion 2. Without it, the program gets a function in place of the service: TS2322, and `label=undefined` at run time.
- How: copy it from [the factory comment]({{url:1}}). Points that a change must keep:
  1. It reads the finished call of core `runMain`, by the name that `emitted` gives and only where `canCallAt` is true.
  2. `isFactoryDeps` of `packages/lint/src/rules/migrate-run/factory-deps.ts` decides what a map is. That file does not change.
  3. `canBuild` is false for a comma expression as the program, for a map behind a type assertion, a condition or a comma expression, and for a spread in the options.

### packages/lint/src/rules/migrate-run/provide-calls.ts
- What: call the handler, count a `runMain` parent as a runner, and build a factory map in the deps of `runMain`.
- Why: criterion 2. Without the second part, `Effect.provide` inside `runMain` is also reported as `autoRunProvide` (`RMC-11`).
- How: make the change of [the factory comment]({{url:1}}): it is the whole diff of this file.
  1. `const checkRunMain = runMainCheck(env)` at the top of `provideCheck`, and `checkRunMain(record) ||` first in the returned function.
  2. `if (runMainLocal(context, callee) !== undefined) return true;` in `isRunnerOperand`, after the check of `runName()`.
  3. `mainFactoryText` and `checkMainFactoryDeps` before `isRunnerOperand`, and `checkMainFactoryDeps(record) ||` after `checkRunFactoryDeps(record) ||`. They use the helpers `wrapperSpec`, `wrappedOp` and `reportRewrite` of this file, and the existing message `autoRunFactoryDeps`.

### packages/lint/src/rules/migrate-imports/support.ts
- What: the known name `runMain`.
- Why: criterion 2. `migrate-imports` then adds the core import.
- How: a private frozen `PROCESS_NAMES` with `{ name: 'runMain', from: '@better-effect/core', typeOnly: false }`, joined into `KNOWN_BY_NAME`.

### packages/lint/src/mapping/seed-module-entries.ts
- What: the row `NodeRuntime.runMain`, after the row `Function.pipe`.
- Why: criterion 3.
- How: exactly `build('NodeRuntime', 'runMain', { replacement: 'runMain(op, { deps, report })', fix: 'auto', rule: 'migrate-run', anchor: 'running', source: 'C35:1059' })`. `[FM-08]` pins the hash `e4dd500c7bc595366bf6d5e62ee9316672ac51158f017be1146d1e8c75dc460d`, which holds only for this row. A path such as `docs/specs/…` in `source` fails `no-repo-paths`.

### packages/lint/src/catalogue/rows/migrate/running.ts
- What: the messages `autoRunMain` and `fallbackRunMain` of the row `migrate-run`.
- Why: criterion 2, the two reports.
- How: `autoRunMain`: "`NodeRuntime.runMain` is replaced by `runMain` from `@better-effect/core`, which takes the deps in its options" / "Write `runMain(op, { deps })`; to set the exit code of a failure, add `exitCode`; see `#running`". `fallbackRunMain`: "This call of `runMain` has options or a shape without an automatic rewrite" / "Write `runMain(op, { deps, report, exitCode })` by hand; see `#running`".

### packages/cli/src/templates/main.ts
- What: delete the file.
- Why: criterion 1, DL-325.
- How: `git rm`.

### packages/cli/src/generate.ts
- What: remove the import of `mainTemplate` and the entry `'airlocks/main.ts': mainTemplate` of `TEMPLATES`.
- Why: criterion 1.
- How: two lines go.

### packages/cli/src/types.ts
- What: remove `'airlocks/main.ts'` from `GeneratedModuleId`.
- Why: criterion 1.
- How: one line goes.

### .changeset/run-main-migration.md (new)
- What: a patch for `@better-effect/cli` and `@better-effect/lint`.
- Why: the API report of `cli` changes, and the codemod has a new rewrite.
- How: one sentence on the rewrite and the file that is no longer written. The saved work of GREEN holds it.

### Generated files
The director writes each one from an entry of `generators` in `ze-factory/config/ze-factory.json`. GREEN edits none by hand.
- `packages/cli/etc/cli.api.md`: the union `GeneratedModuleId` gets smaller. Regenerate it from the merged tree.
- `docs/rules/lint-rules.md`: the two messages, when the page shows them. Main changed this page; regenerate it from the merged tree.
- `docs/migration/effect-to-better-effect.md` and `docs/agent-guide/llms-migration.txt`: the generated blocks.

These do not change:
- `packages/lint/etc/lint.api.md`: it reports the root entry, which exports neither key list nor `MAPPING`.
- `packages/lint/docs/`: the same reason. `[DP-26]` passes with the doc blocks removed.
- `docs/migration/exports/`: a mapping row changes a page only for a module of the package `effect`.

### Done on the branch
These files are frozen at `54b61a4777d944d0f5c1b239648d7edde7e06471`. Neither RED nor GREEN changes them:
- New: `packages/lint/test/rules/migrate-run-main.spec.ts`, `packages/cli/test/codemod-run-main.spec.ts`, `packages/cli/test/templates-no-main.spec.ts`.
- Changed pins: `packages/lint/test/site-keys.spec.ts`, `packages/lint/test/mapping-frozen.spec.ts`, `packages/lint/test/support/site-cases-logging-to-services.ts`, `tools/scripts/test/tested-reuse.spec.ts` (16 recipes become 15).
- Template parts removed: `packages/cli/test/templates-literal-text.spec.ts` with its snapshot, `packages/cli/test/support/templates-sql-cases.ts`, `packages/cli/test/generate.spec.ts`, `packages/cli/test/migrated-fixture-gates.spec.ts`.
- Deleted: `packages/cli/test/templates-main.spec.ts`, `packages/cli/test/templates-main-deadline.spec.ts`, `packages/cli/test/support/templates-main-run.ts`, `packages/cli/test/support/templates-main-programs.ts`. The deadline is the option `exitTimeout` of core `runMain` in `packages/kernel/src/run-main.ts`, which has its own kernel tests.

CI on that head fails in `[TR-13]` and the site-key guard, as RED expects before GREEN.

### Readers that stay green and do not change
- The importers of the two key lists: `packages/lint/src/internal/index.ts` and `packages/cli/src/mapping-table.ts`. The names, types and exports stay.
- `.oxlintrc.json`: it lists the two names for `packages/lint/src/mapping/site-keys.ts`, and they are still exported.
- The other caller of `importRemoval`: `packages/lint/src/rules/no-platform-duplicate.ts`. The helper does not change.
- Only a path in a test or a matcher: `packages/cli/test/check-ck09-ck11.spec.ts`, `packages/lint/test/kit/edges.spec.ts`, `packages/lint/src/rules/bound-hard-deadlines.ts`, `packages/lint/test/rules/bound-hard-deadlines.spec.ts`.
- Prose that still names the generated recipe: `packages/lint/src/mapping/module-fates/bundle-c11.ts`, pinned by `packages/lint/test/mapping-h7-content.spec.ts`; the hand-written text of the migration guide, pinned by `tools/scripts/test/migration-guide.spec.ts`; the pages under `docs/migration/exports/`. #2360 item 6 owns this text.

### Tables that do not apply
- Hostile input: none. PC-053: the rule reads only AST nodes from ESLint and Oxlint, and `packages/cli/src/generate.ts` reads only its own frozen `TEMPLATES`. No caller passes an object with a getter or a proxy.
- Interruptions: none. The change adds no wait, write or retry.
- Backbone: none. RED needs no stub.

### Standards
- ST-21: one issue, one concern. The stale prose stays in #2360, the shared import helper goes to #5334, and a list of layers for `run` goes to {{issue:layer-list}}.
- ST-22: one PR with Conventional Commits, `feat(cli)`.
- ST-46: clean room. The rewrite holds no Effect code. The fixtures name `@effect/platform-node` only as input text.
- EA-01: no new public export. `GeneratedModuleId` gets smaller, and the changeset covers that break. No shim.
- PC-121: each parameter has a meaningful name (`program`, `callee`, `env`, `record`).

### Evidence
The director ran each row. A spec runs in the folder of its project with `node node_modules/@rstest/core/bin/rstest.js run --reporter=md --passWithNoTests=false <spec>`. The lint count comes from `pnpm nx run tools:changed-lint --output-style=static`, and the type checks from `pnpm nx run lint:typecheck --output-style=static` and `pnpm nx run cli:typecheck --output-style=static`.

| Run | Tree | Result |
| --- | --- | --- |
| Round 10: the whole GREEN source change with the four new specs: `migrate-run-main-factory` (48), `codemod-run-main-factory` (5), `migrate-run-main-shapes` (292), `codemod-run-main-shapes` (18), `migrate-run-main` (54), `codemod-run-main` (2), `hostile-variants` (636), `migrate-run` (80), `migrate-run-provide-factory` (15), `templates-no-main` (3) | the branch merged with main, `7a82b6e9e4` | 1153 cases, 0 failed |
| Round 10: `changed-lint` on the five handler files, `packages/lint/src/rules/migrate-run/provide-calls.ts` and the two factory specs | `origin/main`, `53c0a9a2cc` | 8 files, 0 findings |
| Round 10: `lint:typecheck` with the five handler files and `packages/lint/src/rules/migrate-run/provide-calls.ts` | the branch merged with main, `7a82b6e9e4` | passed |
| Round 10: `cli:typecheck` with `packages/cli/test/codemod-run-main-factory.spec.ts` | the same | passed |
| Plan review round 9: `changed-lint` on the whole patch of round 9, with both shapes specs | reported in [the verdict](https://github.com/better-effect/effect/issues/2090#issuecomment-8155915648) | 24 files, 0 findings |
| Round 9, with the handler of that round: `site-keys` (10), `site-key-guard` (8), `migrate-keeps-comments` (38), `mapping-frozen` (8) | the branch merged with main, `fbf0665bb4` | 64 cases, 0 failed |
| Round 7, with the handler of that round: `mapping-table` (9), `tested-reuse` (14), `run-provide-site-key` (6) | the branch merged with main, `8ef7962fdc` | 29 cases, 0 failed |
| Round 6: `changed-lint` with only the two doc blocks removed | `8f9ae37a` | 1 file, 0 findings |
| Round 6: `doc-pages-current` (8), `changed-lint-public` (84), `internal-entry` (8), `exports` (14), `run-provide-site-key` (6), with the same edit | `8f9ae37a` | 120 cases, 0 failed |
| Round 6: `templates-literal-text` (3), `migrated-fixture-gates` (5) | the branch merged with `8f9ae37a` | 8 cases, 0 failed |

The trial moved `packages/cli/src/templates/main.ts` aside in place of a delete, wrote no changeset and regenerated nothing.

Not measured: the state of the new cases at RED, the type check of the two shapes specs and of `packages/lint/test/rules/migrate-run-main-factory.spec.ts`, the type check of `cli` with the template removed, `pnpm check`, the regenerated files, and the full `cli` and `lint` test targets.

### Caveats
- The direct form and the pipe form give two texts. `runMain(Effect.provide(program, layer))` becomes `runMain(program, { deps: layer })`. `runMain(program.pipe(Effect.provide(layer)))` becomes `runMain(provide(program, layer))`, as `run` gets today. When the layer is a factory map, both end in the same form: an op that builds the map with `wire` and provides it (`RMC-240`, `244`).
- A map that cannot be built in place (`RMC-227`…`230`) is reported on the finished core call. When the call came from `NodeRuntime.runMain`, an earlier pass has rewritten it already, so its text is `runMain(program, { deps: … })` and does not compile until the developer builds the map.
- An imported map is built only when the codemod names it in `factoryMapImports`, as for `run`. A plain lint run with no hint reports nothing there (`RMC-238`).
- A list of layers in a pipe, `runMain(program.pipe(Effect.provide([one, two])))`, takes the path of the standalone `provide`. That path is {{issue:layer-list}}.
- A direct import of `runMain` without an alias becomes `runMainOp`: the old name is still declared when the rule picks the new one (`packages/lint/src/kit/emitted-names.ts`).
- `export const main = () => NodeRuntime.runMain(program)` with an imported `program` is reported and not rewritten. The rule reads no types, so it looks the same as a returned runner with imported options (`RMC-105`). The developer changes this call by hand.
- A dropped `value.pipe(NodeRuntime.runMain)` counts as a program when the rule cannot see where `value` comes from: a parameter, a named or default import, a function result. A project object with its own `pipe` that comes in this way is rewritten. The same holds for a local class that inherits `pipe`. The rule reads no types.
- `NodeRuntime[key](program)` gets no report: the rule cannot know the member.
- A call inside a comma expression is judged by the use of the whole expression, so some safe calls there are only reported.
- `program.pipe(Effect.provide(layer), NodeRuntime.runMain)` can get two reports in the first pass, on two nodes: `migrate-pipe` on the argument and this rule on the call. The rewrite of the call takes the argument out of the pipe.
- `emittedName` of `packages/lint/src/kit/emitted-names.ts` does not read whether an import is type-only. The handler checks it itself. The shared function is #5330.
- `importRemoval` leaves a brace for a lone named import beside a default import. The handler does not use it for that form. The shared helper is #5334.
- The other names of `@better-effect/lint/internal` with a doc block have the same dead links on main. This plan touches none of their files. The follow-up is #5325.

### Code review: the riskiest part
Three decisions. First, program or options object, and what happens to the result: `programKinds` in `packages/lint/src/rules/migrate-run/run-main-values.ts`, and `isSafeUse` in `packages/lint/src/rules/migrate-run/run-main-calls.ts`. Second, whose `pipe` it is: `hasOwnPipe` in `packages/lint/src/rules/migrate-run/run-main-pipes.ts`. Third, when the deps are a map that must be built: `mainFactoryCallOf` in `packages/lint/src/rules/migrate-run/run-main-factory.ts`. Then the hook in `packages/lint/src/rules/migrate-run/provide-calls.ts`: `Effect.provide` inside `runMain` must give one report, not two.
