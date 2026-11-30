\# G8 Platform conventions (QG-14)

Status: draft for review, 29 Nov 2026\. Owner of decisions: the user (rows marked CHOICE-FOR-USER). Everything else is adopted per the QG-14 voice decision ("every adopted TAG rule gets an ID and a check; only real choices go to the user").

\*\*Propagation pass, 29 Nov 2026 (evening).\*\* This version carries the evening decisions of D1. New rows PC-111 to PC-116 (§3a): the WinterTC Minimum Common Web API for core (DL-36), Native first (PT-31, DL-34), publishing (DL-37), package names with \`@better-effect/kit\` and \`@better-effect/cli\` (DL-30, DL-31), CLI command names, and recipes under the conventions (DL-05, DL-25 note). Violation rows about removed exports (\`deferred\`, DL-34; \`fromPromise\`, DL-29) and about adapter packages (DL-05) are marked in place, and §4.8 lists the status of every row that changed. The import of Zephyr R6 "Engineering approaches" is \*\*pending\*\* (DL-40, §3b); nothing of it is imported here. The four choices C1 to C4 are unchanged and still open.

\*\*Pass 4, 30 Nov 2026.\*\* R6 engineering approaches imported (§3b, EA-01..EA-15, DL-57); MoSCoW (PC-117), naming C1–C4 decided (PC-118, DL-58), \`onShutdown\` (PC-119).

\#\# 1\. Introduction

\- \*\*Source:\*\* W3C TAG, "Web Platform Design Principles", https\://w3ctag.github.io/design-principles/ (Editor's Draft dated 24 November 2026, W3C Note track; published version at https\://www\.w3.org/TR/design-principles/).  
\- \*\*Read:\*\* 29 Nov 2026, the whole page (about 261 000 characters) in parts with WebFetch: offsets 0, 30 000, 60 000, 100 000 and 200 000, up to the end of §13 and the appendices (acknowledgements, conformance, index, references). Every numbered section from §1 to §13 is accounted for: it is a row in §2, merged into a row (named in Appendix A), or listed as not applicable with a reason (Appendix A).  
\- \*\*Clean room:\*\* the principles below are in our own words. No TAG text is copied beyond a few words of section titles. No Effect code or text is used.  
\- \*\*Inputs:\*\* \`phase3/VOICE-DECISIONS-2026-11-29.md\` (QG-14, meta-rule), \`CONVENTIONS.md\`, arc42 G1 (QG-14 row), G3 (CC-08 Naming), G6 (QS-34, QS-35), and the API specs \`phase2/api/\*.d.ts\` and \`\*.md\` as they were on 29 Nov before the evening review (core, sync, wire, schedule, cache, stream, config, schema, otel, test, lint, codemod, and the eleven \`adapter-\*\` specs, which DL-05 has since turned into recipe sources). Added in the propagation pass: \`phase3/arc42/D1.md\` (DL-05, DL-25 note, DL-26 to DL-40), \`phase3/recipes-plan.md\`, \`phase3/runtime-compat-matrix.md\`.  
\- \*\*How to use (audit, QS-35):\*\* walk the tables row by row. For each row: (1) is the status still right; (2) does the named check exist and run in the one pre-flight command; (3) does the "current compliance" cell still hold for the API specs. A row with no working check is a finding. A new public export is reviewed against every row whose check is \`api-review\`.  
\- \*\*Check vocabulary:\*\*  
  \- \`compiler\`: the TypeScript type check of our declarations or of the type tests.  
  \- \`lint:api/\<rule\>\`: a rule of the \*\*CI API check\*\*, which lints our own public declarations (\`\*.d.ts\` after build). New rules are marked (new). Where a borrowed tool covers it, the tool is named: \`@typescript-eslint/naming-convention\` (MIT, 8.74.0), \`cspell\` (MIT, 10.6.0), \`alex\` (MIT, 11.0.1), \`@microsoft/api-extractor\` (MIT, 7.60.2), \`publint\` (MIT, 0.3.25); all verified with \`npm view\` on 29 Nov 2026\.  
  \- \`lint:\<rule\>\`: a rule of \`@better-effect/lint\` that checks user code (names as in \`lint.d.ts\` or the voice decisions).  
  \- \`test:\<what\>\`: a unit, type or conformance test in our repo.  
  \- \`api-review\`: an item on the API-review checklist (a person or agent signs it per PR).  
  \- \`manual review\`: a periodic audit; no per-PR gate.  
\- \*\*Status vocabulary:\*\* adopted \| adopted-with-deviation (the deviation is stated in the row) \| not-adopted \| CHOICE-FOR-USER.  
\- \*\*Precedence:\*\* QG-14 is mandatory, but how it ranks against higher goals in a collision is open as Q-P3-01 (G1). Rows that deviate name the goal that caused the deviation, so Q-P3-01 can be answered from them.

\#\# 2\. W3C TAG principles that apply to a JS/TS library API

Section numbers (§) are those of the TAG document. "Analog" means the TAG rule targets browsers and we apply its intent to a library.

\| ID \| § \| Principle (our wording) \| What it means for better-effect \| Status \| Check \| Current compliance of API specs \|  
\|---\|---\|---\|---\|---\|---\|---\|  
\| PC-001 \| 1.1 \| When interests conflict, the people affected most come first; theoretical purity comes last. \| Order: end users of apps built with better-effect, then developers and their agents (QG-00), then us as maintainers (QG-13), then elegance. QG-10 Correctness is the floor for all of them. \| adopted \| manual review \| ok \|  
\| PC-002 \| 1.2 \| Merely using the thing must be safe by default. \| Analog: nothing sensitive leaves the process by default. Secrets stay \`Redacted\` in logs and JSON; an error's \`cause\` is not serialised (D-24); telemetry does not record inputs unless asked. \| adopted-with-deviation (analog: "visiting a page" becomes "calling an API with defaults") \| lint:no-leaked-secret; lint:no-leaky-failure-body; test:\`toJSON\` of every failure class omits \`cause\` \| ok (\`Redacted.toJSON\`, failure \`toJSON\`, \`recordArguments\` default \`false\`) \|  
\| PC-003 \| 1.7 \| Add new capability carefully: check what already exists first. \| Before a new export: is it in the platform (e.g. \`structuredClone\`, \`AbortSignal.timeout\`, \`Array.fromAsync\`) or already in our API? If yes, no new export, or a one-line reason in the exception list. \| adopted \| lint:no-platform-duplicate (user code); lint:api/no-platform-duplicate (new, our exports); api-review \| violation: \`collect\` (stream.d.ts) overlaps \`Array.fromAsync\` without a recorded reason (V-34) \|  
\| PC-004 \| 1.8 \| When changing or removing, compatibility comes first; measure usage before breaking. \| Semver; deprecate before removal; an API report diff in CI shows every public change. \| adopted \| test:api-extractor report diff in CI \| n/a (pre-1.0; no published API yet) \|  
\| PC-005 \| 1.9 \| Do not copy known defects for the sake of consistency. \| Familiarity with Effect (QG-03) never justifies reproducing a pattern flagged in the negative-feedback themes F-xx (generators, pipe chains, Scala words). \| adopted \| manual review (against F-xx list) \| ok \|  
\| PC-006 \| 1.10 (and 1.5) \| Use the least data needed; let people control their data. \| Spans and logs record names and tags, not values: argument recording, input echo in issues and similar are opt-in options defaulting to \`false\`. \| adopted \| test:default span attributes of \`traced\` and of the recipes we publish contain no input values \| ok (\`recordArguments\`, \`includeInput\` default \`false\`) \|  
\| PC-007 \| 2.1 \| Look for the simplest solution; easy common case, possible hard case. \| The common case is one call with no options; advanced needs are options or a lower-level function, never mandatory ceremony (no-boilerplate goal, QG-00). \| adopted \| test:agent eval suite (QG-00, ≥ 95 %); api-review \| ok \|  
\| PC-008 \| 2.2 \| Offer high-level and low-level layers that join smoothly. \| High-level helpers are built from public low-level parts, with no cliff between: \`retry(op, { times, delay })\` is sugar over a \`Policy\` function; \`traced\` over the OTel API. \| adopted \| api-review \| ok \|  
\| PC-009 \| 2.4 \| Be consistent; follow precedent unless the gain is large; weigh how common, how usable, how new. \| Precedent order for us: the JS platform first, then TypeScript and React conventions, then the wider npm ecosystem. Inside our own API, the same concept has the same shape everywhere. A break needs a D1 entry. \| adopted \| api-review; lint:api/no-duplicate-concept (new: two exported types with the same members) \| violation: \`semaphore(capacity)\` vs \`channel({ capacity })\` (V-15); \`Clock\` vs \`TimeSource\` (V-30) \|  
\| PC-010 \| 2.5 \| When building on another spec, follow that spec's own guidance. \| AbortSignal (abort reason in \`signal.reason\`), Explicit Resource Management (\`using\`, \`SuppressedError\` semantics), Standard Schema, OpenTelemetry semantic conventions, W3C Trace Context. \| adopted \| test:conformance per spec (abort reason propagates; \`SuppressedError\` chain order; Standard Schema result shape) \| ok \|  
\| PC-011 \| 2.6 \| Features should be detectable by code. \| Detect platform features by presence (\`typeof Uint8Array.fromBase64 \=== "function"\`, \`scheduler.yield\`), never by runtime name or version strings. Our optional parts are separate entry points, so their presence is an import. \| adopted \| lint:api/no-runtime-sniffing (new, our source: bans \`process.versions\`, \`navigator.userAgent\` checks); test:feature-removed fallback \| ok (schedule.md uses \`scheduler.yield()\` "where present") \|  
\| PC-012 \| 2.7 \| Text formats are for humans: readable over compact; a local error stays local. \| Our JSON outputs (failure \`toJSON\`, migration report, lint catalogue, \`llms.txt\`) use whole words as keys; one bad entry never invalidates the whole file. \| adopted \| manual review \| ok \|  
\| PC-013 \| 2.13 \| When the owning context is gone, fail fast or abort cleanly; do not wait for garbage collection. \| Analog: work started on a closing scope, a disposed handle or a closed channel fails or returns at once; nothing relies on GC to stop. \| adopted-with-deviation (analog: "document no longer fully active" becomes "scope or handle closing") \| test:spawn on closing scope, \`send\` on closed channel, \`lease\` on disposed \`lazy\` \| ok (S-sync-30, \`send\` resolves \`false\` after close) \|  
\| PC-014 \| 2.15 \| Usability before compatibility with third-party tools. \| We do not bend the API for one bundler or linter; we still pick the tool-friendly option when two are equally usable. \| adopted \| api-review \| ok \|  
\| PC-015 \| 2.16 \| Compose; subclass only when the child can stand in for the parent everywhere. \| Interface extension only where substitutable (\`Channel\` \= \`Sender\` & \`Receiver\`; failures extend \`Error\`); no deep class trees. \| adopted \| compiler (assignability type tests); api-review \| ok \|  
\| PC-016 \| 5.1 \| Use JavaScript's own idioms; do not design for other languages. \| Iterables, \`for await\`, \`using\`, Promises, getters, string unions. No cross-language abstractions (no \`Option\`, no \`Either\`). \| adopted \| api-review; lint:api/banned-word \| ok \|  
\| PC-017 \| 5.2 \| Outside changes reach code only between tasks, never mid-run. \| State a user can read on a handle (\`size\`, \`closed\`, \`available\`) changes only at an \`await\` point or by the user's own synchronous call, never during a synchronous stretch of user code. \| adopted \| test:state is unchanged across a synchronous block while other ops progress \| ok \|  
\| PC-018 \| 5.3 \| Do not make garbage collection observable. \| No public behaviour depends on GC timing; cleanup is \`using\` / \`await using\`. Internal \`WeakRef\` use for memory only (S-cache-18) is allowed. \| adopted \| lint:api/no-gc-semantics (new, our source: \`FinalizationRegistry\` only in dev diagnostics) \| ok \|  
\| PC-019 \| 6.1 \| Options are plain input objects; stateful things are objects with identity; no static-only "fake classes". \| An options object is read once at the call and never kept or mutated by us; handles (\`channel\`, \`lazy\`, \`keyed\`) carry state; no class exists only to hold static functions. \| adopted \| test:mutating an options object after the call has no effect; api-review \| ok \|  
\| PC-020 \| 6.2, 6.4 \| Getters act like data: no side effects, no throwing, cheap, the same object while nothing changed. \| \`size\`, \`closed\`, \`done\`, \`current\` are side-effect free; \`done\` returns the same Promise on every read. Anything else is a method. \| adopted \| test:getter purity and identity for every handle getter \| violation: \`FakeClock.pending\` returns an array from a getter (V-22) \|  
\| PC-021 \| 6.3 \| Decide live vs snapshot; changing lists come from methods as snapshots. \| Collections that change (\`keys()\`) are methods returning a fresh array; live scalars may be getters. \| adopted \| api-review \| violation: \`FakeClock.pending\` (V-22) \|  
\| PC-022 \| 6.5 \| Optional and primitive arguments go in an options object. \| Positional only for the required subject(s) of the call; at most one positional primitive, and only when the function name says what it is (\`timeout(op, ms)\`, \`take(source, count)\`, \`debounce(source, ms)\`). Never a positional boolean. \| adopted-with-deviation (one named primitive may stay positional, following \`setTimeout\` / \`AbortSignal.timeout(ms)\` precedent) \| lint:api/no-positional-boolean (new); lint:api/no-optional-positional-primitive (new); api-review \| violation: \`drain(max?)\` (V-13), \`semaphore(capacity)\` (V-15), \`Kv.set(key, value, ttlMs?)\` (V-14) \|  
\| PC-023 \| 6.6 \| Make arguments optional where possible; booleans default to \`false\`; the options object itself is optional when all its members are. \| Every boolean option is named so that \`false\` (absent) is the default. \| adopted \| lint:api/boolean-default-false (new: reads the \`Default\` text in the doc comment) \| violation: \`MemoOptions.shareInFlight\` default \`true\` (V-16); \`RunMainOptions.report\` default \`true\` (V-17) \|  
\| PC-024 \| 6.7 \| Name options so the default is obvious; avoid negated names. \| No \`no\*\`, \`disable\*\`, \`un\*\` option names; a two-way setting with no natural "off" is a string union. \| adopted \| lint:api/no-negative-option (new) \| violation: \`MapOpOptions.unordered\` (V-18); \`GateOptions.open\` shares a word with \`Gate.open()\` (V-19) \|  
\| PC-025 \| 6.8 \| Overload only when behaviour is the same (one vs many, with or without options); different behaviour gets a separate function. \| \`all(tuple)\` / \`all(iterable)\` and \`timeout(op, ms\[, options\])\` are fine; an overload that changes the callback contract is not. \| adopted \| api-review \| violation: \`mapOp\` has two callback contracts (V-33) \|  
\| PC-026 \| 6.9 \| Classes should be constructible unless there is a reason. \| Handles are plain objects from factory functions (tree-shaking, no \`this\` binding, QG-08); the only public classes are failure classes, and those have constructors. \| adopted-with-deviation (no classes for handles; see CHOICE C1 for the factory names) \| api-review \| ok \|  
\| PC-027 \| 6.10 \| Be synchronous when nothing waits. \| Non-waiting reads and writes are synchronous (\`trySend\`, \`peek\`, \`has\`, \`invalidate\`); anything that may wait on I/O, a lock or time returns a Promise or an op. \| adopted \| api-review \| ok (see caveat on \`Keyed.clear\` vs \`Memoised.clear\`) \|  
\| PC-028 \| 6.11 \| Asynchronous results are Promises; callbacks only for synchronous hooks; no reliance on microtask order. \| Ops run to Promises; \`on\*\` callbacks are synchronous notifications; documented behaviour never depends on how many microtasks pass. \| adopted \| compiler (return types); api-review \| ok \|  
\| PC-029 \| 6.12 \| Cancel with \`AbortSignal\`, passed in the options object; abort is a request. \| Every call that can wait accepts \`signal\` in its options (our rule PC-102). Our guarantee is stronger than the platform's: a scope returns only after children stopped (QG-10.3). \| adopted \| lint:api/signal-in-options (new); lint:forward-signal (user code); test:abort reaches children within one event-loop turn \| violation: positional \`signal\` in 12 members (V-01 to V-08); \`migrate\` takes no signal (V-09); 4 callback types with the signal not last (V-10, V-11) \|  
\| PC-030 \| 6.13 \| Use strings for enumerated values; a dictionary, not bit flags, for combinations. \| String literal unions (\`"wait" \\\| "drop" \\\| "slide"\`); no TS \`enum\` (erasable syntax only); no numeric flags. \| adopted \| compiler (erasable-syntax-only); lint:api/no-enum (new) \| ok \|  
\| PC-031 \| 6.14 \| Asynchronous is the default; a synchronous twin is the exception and is marked in its name. \| Our non-waiting twins use a \`try\` prefix (\`trySend\`, \`tryReceive\`, \`tryAcquire\`) and return at once with \`false\` / \`undefined\`; there is no blocking twin, so no \`Sync\` suffix. \| adopted-with-deviation (\`try\` prefix instead of \`Sync\` suffix, because the twin does not block) \| lint:api/sync-twin-naming (new) \| ok \|  
\| PC-032 \| 6.15 \| Bytes go out as \`Uint8Array\`. \| Any binary output is \`Uint8Array\`, never \`ArrayBuffer\` or Node \`Buffer\`. \| adopted \| lint:api/bytes-are-uint8array (new) \| n/a (no binary outputs in current specs) \|  
\| PC-033 \| 6.16 \| A function that only causes an effect returns \`undefined\`. \| Effects return \`void\`, except that a call whose effect may not happen returns \`boolean\` ("did it take effect") when the caller needs that to decide (\`close\`, \`send\`, \`resolve\`); never \`this\` for chaining. \| adopted-with-deviation (boolean "took effect" results allowed) \| api-review \| ok \|  
\| PC-034 \| 6.17 \| Reuse existing scheduling mechanisms. \| Analog: yielding uses platform scheduling (\`scheduler.yield()\`, timers, \`queueMicrotask\`); no private scheduler or task queue. \`yieldNow()\` needs an exception-list reason (platform availability differs). \| adopted-with-deviation (analog of HTML task sources) \| lint:no-platform-duplicate \| ok (\`yieldNow\` is not yet in the specs) \|  
\| PC-035 \| 7.1 \| A one-time occurrence is a Promise. \| "Finished" is a Promise (\`Task.done\`, \`Receiver.done\`); not a callback or an event. \| adopted \| api-review \| ok \|  
\| PC-036 \| 7.3 \| Notifications fire before the related Promise settles. \| \`onAttempt\`, \`onError\` and similar run before the op or Promise they describe settles, so a caller awaiting the result sees all notifications. \| adopted \| test:callback order for \`retry\`, \`repeat\`, \`fallback\`, \`wire\` \| ok (to be proven by the test) \|  
\| PC-037 \| 7.4, 7.10 \| Do not invent listener machinery; use the platform's. \| A single \`on\<Event\>\` callback in options is allowed. Several listeners use \`EventTarget\` or, for value streams with backpressure, an async iterable (\`topic\` subscriptions). No custom \`addListener\` / \`removeListener\`. \| adopted-with-deviation (async iterables instead of \`EventTarget\` for value streams, because they carry backpressure and end with \`for await\`) \| lint:api/no-listener-registry (new: bans \`add\*Listener\`/\`on(\`/\`off(\` members) \| ok \|  
\| PC-038 \| 7.6 \| Name events in one pattern, present tense. \| Callback options are \`on\` \+ a present-tense verb or a noun (\`onAttempt\`, \`onError\`, \`onExit\`); never past tense (\`onAttempted\`). \| adopted \| lint:api/callback-naming (new) \| ok \|  
\| PC-039 \| 7.7 \| Events announce; they do not cause or prevent. \| The return value of an \`on\*\` callback is ignored. A callback whose result decides something is named for what it produces (\`exitCode\`, \`render\`, \`orElse\`). \| adopted \| lint:api/on-callback-returns-void (new: \`on\*\` types return \`void\` or \`void \\\| PromiseLike\<void\>\`) \| violation: \`LambdaOptions.onFailure\` returns the response (V-32) \|  
\| PC-040 \| 7.8 \| Guard against re-entry. \| Publishing from inside a subscriber, sending from inside a receive loop or invalidating from inside a load does not recurse without bound. \| adopted \| test:re-entrant \`publish\`, \`send\`, \`invalidate\` \| ok (to be proven by the test) \|  
\| PC-041 \| 7.9 \| State lives on the object, not on the event. \| Notifications describe what happened (\`AttemptEvent\`); current state is read from the handle. \| adopted \| api-review \| ok \|  
\| PC-042 \| 8.1 \| Pick numeric types deliberately; no silent wrap or clamp; do not mix BigInt and Number in one argument. \| Counts and capacities are checked at the call (non-integer or negative → \`RangeError\` defect); no silent rounding; a numeric parameter is \`number\` or \`bigint\`, never both. \| adopted \| test:\`RangeError\` for bad capacity, permits, times \| ok \|  
\| PC-043 \| 8.3 \| Measure time in milliseconds. \| Every duration is milliseconds; no seconds, no ISO duration strings in our API (Q-P01-05 stays open for input forms). \| adopted \| lint:no-suspicious-duration; lint:api/duration-name (new) \| violation: \`QueueHandlerOptions.retryDelaySeconds\` (V-27) \|  
\| PC-044 \| 8.4 \| Represent points in time with a proper type; avoid the mutable \`Date\`. \| How our API represents timestamps. \| CHOICE-FOR-USER (C3) \| compiler (after the choice) \| mixed: numbers everywhere except \`FakeClockOptions.now\` and \`FakeClock.set\` (\`Date \\\| number\`) \|  
\| PC-045 \| 8.5 \| Errors are \`Error\` (or \`DOMException\`) objects. \| Every typed failure and every misuse defect we create is an \`Error\` subclass with a real \`name\`. \| adopted \| compiler (failure classes extend \`Error\`); lint:no-throw-failure \| ok \|  
\| PC-046 \| 10.1 \| Make new features polyfillable and detectable. \| Analog: we ship no polyfills and patch nothing; every helper is ordinary code that the eject codemod can remove (QG-03.2; delivered as \`eject\` of \`@better-effect/cli\`, DL-31). \| adopted-with-deviation (analog: we are the userland layer, not the platform) \| test:eject codemod (compiles, tests pass, no \`@better-effect\` dependency) \| ok \|  
\| PC-047 \| 10.2, 10.3 \| Expose to workers where possible; expose everywhere only what does no I/O. \| Root entries of core, sync, wire, schedule, cache, stream, schema, config run in every runtime (Node, Bun, Deno, browsers, Workers, web workers). Anything that does file or process I/O lives in a subpath or in a recipe in the user's project (DL-05: there are no adapter packages). Core is held to the narrower rule PC-111. \| adopted \| test:bundle each root entry for a browser and a Workers target with no \`node:\` imports; lint:api/no-node-builtins-in-root (new) \| ok (\`dirSource\` / \`jsonSource\` in \`@better-effect/config/fs\`, D-26) \|  
\| PC-048 \| 10.6 \| Extend an existing manifest rather than create a new one. \| Analog: our settings live in files users already have (\`package.json\`, \`eslint.config.\*\`, \`tsconfig.json\`); no \`better-effect.config.\*\` file. \| adopted-with-deviation (analog: manifests become config files) \| manual review \| ok \|  
\| PC-049 \| 10.7 \| Serialise the way developers expect; round trips are stable. \| \`toJSON\` output is stable and idempotent; decode(encode(x)) does not drift; secrets serialise as a placeholder. \| adopted \| test:round trip for every failure class and \`Redacted\` \| ok \|  
\| PC-050 \| 10.8 \| Errors and diagnostics must help the developer. \| Every misuse defect, type-level error and lint message says what is wrong and how to fix it, in plain words for agents (meta-rule). \| adopted \| test:message snapshot per defect; lint:api/rule-message-has-fix (new, checks \`RuleModule.meta.messages\`) \| ok (e.g. \`WireInputError\` message) \|  
\| PC-051 \| 10.9 \| Use reviewed, current cryptography only. \| No home-made crypto; ids via \`crypto.randomUUID\`; \`random()\` and \`seeded()\` are documented as not for security. \| adopted \| manual review \| ok \|  
\| PC-052 \| 11.1 \| Each requirement names who must meet it, including what happens with bad input. \| Spec statements (S-xx) say whether the user or the library must do something, and what misuse does (defect, typed failure or type error). \| adopted \| manual review (spec audit) \| ok \|  
\| PC-053 \| 11.2 (and 11.2.1) \| Specify fully and without ambiguity; write algorithms as numbered steps. \| Behaviour statements are testable; multi-step behaviour (abort order, cleanup order, retry loop) is written as numbered steps in the spec. \| adopted \| manual review \| ok \|  
\| PC-054 \| 11.2.2 \| Make state explicit. \| Handles expose state as explicit members (\`closed\`, \`size\`, \`current\`), not as something to infer from prose or from errors. \| adopted \| api-review \| ok \|  
\| PC-055 \| 11.3 \| Extend through the main spec; use a registry only when many parties extend. \| We extend in our own next version or through ports (deps, \`Clock\`, airlocks); no global registries, no plugin lookup by string. \| adopted-with-deviation (ports instead of registries) \| lint:no-ambient-deps \| ok \|  
\| PC-056 \| 11.5 (and 11.5.1) \| Do not monkey patch. \| We never change globals, prototypes or other packages; importing any entry has no side effects. Type augmentation is allowed only of our own modules (otel augments our \`RunContext\`). \| adopted \| test:importing every entry leaves \`globalThis\` and built-in prototypes unchanged; publint (\`sideEffects: false\`) \| ok \|  
\| PC-057 \| 12.1 \| Plain US English that most developers understand; readability over brevity; abbreviations only if extremely common. \| US spelling in every identifier; no abbreviations beyond the list decided in C2 (our rule PC-104 is stricter than TAG). \| adopted \| lint:api/us-spelling (new, cspell \`en-US\`); lint:api/no-abbreviation (PC-104) \| violation: \`Memoised\`, \`summarise\`, \`catalogue\` (V-23) \|  
\| PC-058 \| 12.2 \| ASCII names. \| Identifiers and string-union values are ASCII. \| adopted \| lint:api/ascii-names (new) \| ok \|  
\| PC-059 \| 12.3 \| Ask around; prefer web-platform words; inclusive language. \| Prefer the platform's word over another community's (\`signal\`, not "interruption"); allowlist / blocklist wording; "they" for personas in docs. \| adopted \| lint:api/banned-word (QG-12 list); \`alex\` on docs \| ok \|  
\| PC-060 \| 12.4 \| Name by purpose; no code names, branding or implementation detail. \| A name says what the thing does for the user. Metaphors are allowed only when the agent guide defines them once (\`airlock\`, user decision 29 Nov). \| adopted \| api-review \| ok (see caveat on \`airlock\`) \|  
\| PC-061 \| 12.5 \| Related names agree in part of speech and negation; one word, one meaning. \| Same word, same meaning, same shape across packages (CC-08 rule 1). \| adopted \| lint:api/one-meaning (new: same identifier exported with different signatures); api-review \| violation: \`drain\` (V-28), \`settle\` (V-29), \`Clock\` / \`TimeSource\` and \`clock\` / \`time\` (V-30), \`open\` (V-19) \|  
\| PC-062 \| 12.5 \| Boolean properties and options have no \`is\` prefix; side-effect-free functions that answer a question do. \| \`closed\`, \`aborted\`-style properties; \`isRedacted(x)\`, \`isTransient(x)\` functions; \`has(key)\` methods. \| adopted \| \`@typescript-eslint/naming-convention\` (boolean-typed properties may not start with \`is\`) \| violation: \`Deferred.isDone\`, \`Gate.isOpen\` (V-20, V-21) \|  
\| PC-063 \| 12.5 \| Casing as in the platform: camelCase functions and members, PascalCase types, initialisms all caps except at the start of a camelCase name, lowercase string values. \| \`toJSONSchema\`, \`AIFailure\`, \`MCPFailure\`, \`RPCUnavailable\`; but \`jsonSource\`, \`mcpTool\` (initialism first). \| adopted \| \`@typescript-eslint/naming-convention\` with an initialism list (JSON, URL, HTTP, SQL, AI, MCP, RPC, SDK, ID) \| violation: \`Json\*\`, \`Ai\*\`, \`Mcp\*\`, \`Rpc\*\`, \`Sdk\*\` names (V-24) \|  
\| PC-064 \| 12.5 \| Factory functions start with \`create\` (new empty thing) or \`from\` (built from existing data). \| How we name functions that make handles (\`channel\`, \`semaphore\`, \`lazy\`, \`keyed\`, \`memo\`). \| CHOICE-FOR-USER (C1) \| lint:api/factory-naming (new, after the choice) \| deviates today: handle factories are bare nouns. The one export that followed \`from\`, \`fromPromise\`, was removed on 29 Nov evening (DL-29) \|  
\| PC-065 \| 12.6 \| Mark dangerous features, where possible with an \`unsafe\` prefix. \| \`unsafe\` is reserved for anything that breaks a type guarantee (for example a future unchecked cast). Options that weaken a runtime guarantee carry a word that names the risk (\`abandonAfter\`, \`reveal\`) and a lint rule. \| adopted-with-deviation (warning word instead of \`unsafe\` prefix for runtime guarantees) \| lint:require-abandon-after (edges only); lint:no-leaked-secret; api-review \| ok \|

\#\# 3\. Our own conventions (voice session 29 Nov 2026, G3 CC-08, QS-34)

\| ID \| Rule (from) \| What it means for better-effect \| Status \| Check \| Current compliance of API specs \|  
\|---\|---\|---\|---\|---\|---\|  
\| PC-101 \| Options last (voice QG-14; \`fetch(url, options)\` style) \| A function or method has at most one options object and it is its last parameter (rest parameters that exist only for type errors, such as Drizzle \`...admission\`, do not count). \| adopted \| lint:api/options-last (new) \| violation: \`scope(body)\` has no options parameter although \`scope(fn, { onExit, abandonAfter })\` is decided (V-12) \|  
\| PC-102 \| \`signal\` inside the options object (voice QG-14; TAG §6.12) \| (a) Functions and methods users call take \`signal\` only as \`options.signal\`. Exception: when the signal is the subject of the call and named by it (\`takeUntil(source, signal)\`, per CONVENTIONS). (b) Callbacks we call get the signal as their \*\*last\*\* parameter, or as a member of the one context object they receive (op body, wire factory) (airlock precedent: \`pg((signal) \=\> …)\`). \| adopted \| lint:api/signal-in-options (new); lint:api/callback-signal-last (new) \| violation: V-01 to V-11 \|  
\| PC-103 \| Nouns for things, verbs for actions; one word never both (voice QG-14; CC-08 rule 1\) \| A function that makes a handle is a noun (its name is the thing it returns); a function that does something, or wraps an op to change what it does, is a verb or a participle (\`run\`, \`retry\`, \`settle\`, \`traced\`). \| adopted \| lint:api/factory-naming (new, word-class list); api-review \| violation: \`lazy\`, \`keyed\`, \`exponential\`, \`seeded\` are adjectives (V-35); \`open\` is both verb and option (V-19) \|  
\| PC-104 \| No abbreviations except \`ms\` (voice QG-14; QS-34) \| Applies to every public identifier, including parameter names in declarations (they show in hover and in the agent guide). Initialisms that are platform or protocol names (JSON, URL, HTTP, SQL, AI, MCP, RPC, SDK, ID) are names, not abbreviations. Names taken from a host API we mirror (\`env\`, Workers \`ctx\`, Hono \`c\`) are exempt (PC-107). Generic type parameters are exempt. Further exceptions: C2. \| adopted \| lint:api/no-abbreviation (new, cspell dictionary plus our exception list) \| violation: V-25 (list depends on C2) \|  
\| PC-105 \| Plain names from JS/TS/React; QG-12 banned list with the exception-list rule (voice QG-12; CC-08 rules 2–4; QS-28) \| Banned FP/Scala words fail the API check unless an exception entry says the word means exactly what the platform means, with a one-line reason. \| adopted \| lint:api/banned-word \| violation: \`Tag\` family (\`Tagged\`, \`TagOf\`, \`\_tag\`, lint rules \`unique-tag\`, \`no-tag-\*\`) — banned word with no platform meaning (C4); exception entries missing for \`cause\` and \`Exit\` (V-36) \|  
\| PC-106 \| One way per task (voice QG-11; CC-08) \| No aliases, no two shapes for one concept, no helper the platform already has without a recorded reason. \| adopted \| lint:api/no-duplicate-concept (new); lint:no-platform-duplicate; CI API duplicate check \| violation: \`Clock\` / \`TimeSource\` (V-30); \`Date \\\| number\` inputs (C3); \`collect\` (V-34); \`mapOp\` overloads (V-33) \|  
\| PC-107 \| Mirrored shapes (derived in this audit from PC-009 and QG-03) \| A port that third-party objects must satisfy as they are (e.g. \`Kv\`, satisfied by a Keyv instance) may copy that library's method shape, and types that describe a host API (Workers, Lambda) keep the host's names (\`env\`, \`ctx\`, \`delaySeconds\`, \`getRemainingTimeInMillis\`). Each such type carries a \`@mirrors \<package or host\>\` doc tag. \| adopted \| lint:api/mirrors-tag (new: a rule exemption needs the tag) \| ok once tags are added (\`Kv\`, \`WorkersQueueMessage\`, \`LambdaContext\`) \|  
\| PC-108 \| Duration names (derived in this audit from TAG §8.3, PC-009 and the decided name \`abandonAfter\`) \| All durations are milliseconds, so names carry no unit suffix (\`deadline\`, \`retryAfter\`, \`window\`); a bare duration parameter is named \`ms\`. \| adopted \| lint:api/duration-name (new) \| violation: mixed suffixes (V-26) \|  
\| PC-109 \| Abbreviation exceptions (PC-104 vs QG-12 familiar names) \| Which short forms, if any, besides \`ms\`, stay. \| CHOICE-FOR-USER (C2) \| lint:api/no-abbreviation exception list \| open until C2 \|  
\| PC-110 \| Failure discriminant word (QG-12 banned \`Tag\`; TAG §8.5, §12.3) \| Whether typed failures are told apart by \`\_tag\` (our word) or by the platform's \`name\`. \| CHOICE-FOR-USER (C4) \| compiler; lint:api/banned-word \| open until C4 \|

\#\#\# 3a. Rows added by the evening review (29 Nov, DL-05, DL-30, DL-31, DL-34, DL-36, DL-37)

These rows are decided (their DL is named). What is not decided is said in the row.

\| ID \| Rule (from) \| What it means for better-effect \| Status \| Check \| Current compliance \|  
\|---\|---\|---\|---\|---\|---\|  
\| PC-111 \| WinterTC (Ecma TC55) Minimum Common Web API for core (C-03, DL-36) \| \`@better-effect/core\` uses only ECMAScript features and the web APIs of the Minimum Common Web API: Promise, AbortSignal, \`Symbol.asyncDispose\`, async iterables, Web Streams. Nothing Node-specific. Language features such as \`using\` are not web APIs: they are governed by the runtime matrix and the build (PC-113). \| adopted \| lint:core-mcwa-only (our repository only; lint plan row 54; allow-list generated from the API index, matrix CK-01); test:WinterTC test-suite subset (matrix CK-02); test:bundle core for every target of the matrix \| not yet checked: the rule and its allow-list do not exist. The matrix has measured values for Node 24, Bun, Deno and workerd; browsers, Fastly and Akamai are open (Q-P3-26 to Q-P3-28). Whether the rule also covers the other packages' root entries: Q-PC-03 \|  
\| PC-112 \| Native first (Zephyr PT-31; DL-34) \| For every capability, in this order: (1) a platform built-in; (2) a proven library, used directly through an airlock or a recipe; (3) our own code, only when it adds the signal, \`using\`, typed errors or Effect parity. Every export of ours names which of those four reasons it has. \| adopted \| lint:no-platform-duplicate (user code; lint plan row 47); api-review "native-first check" for every new export; lint:api/no-duplicate-concept \| applied on 29 Nov evening: \`deferred\` removed in favour of \`Promise.withResolvers()\`; \`channel\`, \`semaphore\`, \`memo\`, \`batch\` kept, each with a reason. Still to review under this row: \`collect\` against \`Array.fromAsync\` (V-34), \`yieldNow\` against \`scheduler.yield()\` (PC-034) \|  
\| PC-113 \| Publishing (DL-37, C-06) \| ESM only. One build that targets ES2022: \`using\` is downleveled to \`try\`/\`finally\`, with a \`Symbol.asyncDispose\` shim. No top-level await anywhere, so \`require()\` of our ESM keeps working on Node 22.12 and later. Export conditions only where the code differs (\`development\` for \`liveOps\`). A per-platform build only if the runtime matrix forces one. \| adopted \| lint:no-top-level-await (our repository only; lint plan row 55\) and the dist scan of \`be check\` (matrix CK-05); publint \`--strict\`; \`@arethetypeswrong/cli\`; test:\`require()\` smoke test of every package \| not yet checked: no package is built yet \|  
\| PC-114 \| Package names (DL-30, DL-31; scope D-17) \| Scope \`@better-effect/\*\`. One package per capability, plus the umbrella \`@better-effect/kit\` with one subpath export per package (\`@better-effect/kit/schedule\`) and no barrel file. The command-line tool is \`@better-effect/cli\`. The scope and \`kit\` are working names that follow the open product name. No package name contains a retired word: "adapter" (DL-05) or "codemod" (DL-31). \| adopted (working names) \| lint:api/package-name (new: scan of our manifests for scope, allowed names and retired words); size-limit per subpath of \`kit\` \| ok for the decided set. Not yet re-labelled: the phase 2 spec files named \`adapter-\*.d.ts\` and \`codemod.d.ts\` (the API area of this pass re-labels them) \|  
\| PC-115 \| CLI command and flag names (DL-31; PC-023, PC-103, PC-104) \| Commands are verbs, and there are three: \`init\`, \`upgrade\`, \`eject\`. Flags are whole words in kebab case (\`--only\`, \`--report-dir\`). A boolean flag is off by default; a \`--no-…\` flag exists only where the default is on for a stated reason. The bin name \`be\` is a working name. \| adopted for the three commands; the flags are a proposal \| api-review (CLI checklist); test:snapshot of \`--help\` \| deviates today: \`--no-install\` (a negated flag, PC-023), bin \`be\` (an abbreviation, C2). The stage flags of \`upgrade\` are a proposal (\`phase3/migration-automatic.md\` Q-MIG-14). Whether QG-14 covers a CLI at all, or only the library API: Q-PC-04 \|  
\| PC-116 \| Recipes follow the conventions (DL-05; D1 DL-25 note) \| Recipe code that we publish in the docs and the agent guide is held to every PC row, although it belongs to the user once copied: options last, \`signal\` last in callbacks, duration names, initialism casing, no abbreviations. \| adopted \| docs CI (CC-16 Recipe conformance) runs the \`lint:api/\*\` rules over the recipe sources \| violations carried over from the phase 2 adapter specs, to fix when each recipe is written: V-10, V-17, V-27, V-32 and the adapter parts of V-24, V-25, V-26, V-36 (§4.8) \|

\#\#\# 3b. Engineering approaches imported from Zephyr R6 (decided 30 Nov 2026, DL-57, Q-P3-25)

The user decided that the code-level principles apply to a library, each with a check. Service-level rules do not apply.

\*\*Source.\*\* Zephyr R6 "Engineering approaches" (Drive \`1V6ehEf0thQnZJ0\_oiZvjQMnr2b\_IqMbojR3nhiKGQBU\`), decisions 1–11 of 28 Nov.

\*\*Adaptations for a library:\*\*  
\- A Zephyr "domain" reads as \*\*one of our packages\*\* (\`@better-effect/\<pkg\>\`).  
\- A Zephyr "contract" reads as \*\*a package's public \`.d.ts\`\*\*.

\*\*Statuses are R6's:\*\*  
\- main approach;  
\- rule (blocks a merge);  
\- guideline (never blocks alone);  
\- reference;  
\- drop.

\*\*Precedence (R6 decision 1, adopted):\*\*  
1\. constraints, never traded: correctness (QG-10), the C-xx constraints, package boundaries;  
2\. KISS;  
3\. YAGNI;  
4\. DRY within a package;  
5\. SOLID;  
6\. GRASP.

\| ID \| Common name (R6 decision 11\) \| Status \| How better-effect applies it \| Check \|  
\|---\|---\|---\|---\|---\|  
\| EA-01 \| KISS \| Rule \| The smallest API and implementation that meets the requirement. Each export must name the user task it serves (QG-01, ≤ 60 core exports) \| API review row "task served"; export-count check; ESLint core \`complexity\` (cyclomatic, 10; 8 in core) and \`max-depth\` 3\. (\`eslint-plugin-sonarjs\` is LGPL-3.0-only, excluded by C-13; a cognitive-complexity check is open as Q-LT-20, e.g. Biome, MIT OR Apache-2.0) \|  
\| EA-02 \| YAGNI \| Rule \| No speculative options, extension points or exports. Deferred items are listed as open questions, never built ahead \| API review; knip finds unused exports (QG-13) \|  
\| EA-03 \| DRY within a package (R6 decision 2\) \| Rule \| One place per piece of knowledge inside a package. Across packages, share only through a published type, never by copying code. One meaning per term: G4 glossary, banned-word list \| jscpd in \`better-effect check\` (Q-LT-19); banned-word check (CC-08) \|  
\| EA-04 \| Single responsibility \| Rule \| One reason to change per module; one capability per package (PC-114) \| Review; module size limit in lint (max-lines 400\) \|  
\| EA-05 \| Open/closed \| Rule \| New runtimes and libraries are added as recipes or airlocks, without editing core (DL-05) \| Core API diff must stay empty for a new recipe (CC-16) \|  
\| EA-06 \| Liskov substitution \| Rule \| Every implementation of a shared contract passes the same tests: the shim against native \`AbortController\`, \`fakeClock\` against the real clock, a fake dep against the real one \| Conformance suite run per implementation (CK-06; test package) \|  
\| EA-07 \| Interface segregation \| Rule \| Ops declare only the deps they use; subpath exports keep imports narrow (DL-30) \| Compiler (deps subset); lint \`no-unused-deps\` \|  
\| EA-08 \| Dependency inversion \| Rule \| Ops depend on typed deps, never on concrete clients; library calls go through airlocks \| Lint \`no-raw-throwing-call\`, \`consistent-dep-names\` (DL-47) \|  
\| EA-09 \| Anti-corruption layer (DDD) \| Main approach \| The \*\*airlock\*\* is our ACL, in both directions (DL-05) \| CC-17 rules; airlock lint set \|  
\| EA-10 \| Ports and adapters (hexagonal) \| Main approach \| Core is runtime-free. Platforms plug in at the edge through inbound airlocks. The word "adapter" is banned in our own API (DL-51), but the pattern's name may be cited \| C-03 (WinterTC only), lint \`core-mcwa-only\` \|  
\| EA-11 \| Make illegal states unrepresentable \| Rule (stronger than Zephyr's guideline, because types are our product) \| Discriminated unions (\`kind\`, error \`name\`); the \`idempotent\` marker (DL-48); \`transient\` flag (DL-54) \| Compiler; QG-05 type tests \|  
\| EA-12 \| Low coupling / high cohesion (GRASP) \| Rule \| Few, explicit imports between packages; no cycles (QG-13) \| Dependency-cycle check; package boundary lint \|  
\| EA-13 \| Information expert, creator, controller, polymorphism, pure fabrication (GRASP) \| Guideline \| Review vocabulary only \| — \|  
\| EA-14 \| Distributed-systems rules (R6 decision 10), the parts that apply to a library \| Rule \| Timeouts are available on every remote call (\`timeout\`, \`abandonAfter\`); bounded retries with backoff for network calls (DL-33, lint \`no-instant-network-retry\`); idempotency as a type (DL-48); fail closed (a missing platform feature fails with a fix message, DL-62) \| The lint rules named; compiler \|  
\| EA-15 \| Not applicable to a library (dropped here, kept in Zephyr) \| Drop \| Bounded contexts as services; domain events; event-driven architecture; CQRS; event sourcing; transactional outbox; sagas; strangler fig (except the migration bridge, QG-03.4); twelve-factor config; circuit breaker and bulkhead as library features (recipes may show them); clean/onion architecture (dropped in R6 too) \| — \|

\#\#\# 3c. Standards added 30 Nov 2026

\| ID \| Standard \| Decision \| Check \|  
\|---\|---\|---\|---\|  
\| PC-117 \| \*\*MoSCoW prioritisation\*\* (Must, Should, Could, Won't). Same as Zephyr ST-47 \| DL-60. Quality goals carry a tier (G1 §1.2.6). Won't \= explicit non-goals that agents must not add \| G1 tier column; agent guide lists the Won't items; review \|  
\| PC-118 \| Naming choices C1–C4 \| DL-58: bare-noun factories (C1); abbreviations limited to \`ms\`, \`op\`, \`deps\`, \`db\`, and initialisms do not count (C2); timestamps are epoch-millisecond numbers (C3); errors told apart by the platform \`name\` field, not \`\_tag\` (C4) \| Banned-word and abbreviation check; lint \`no-underscore-tag\`; types (\`Tagged\` sets a literal \`name\`) \|  
\| PC-119 \| One name, one meaning (rename) \| DL-55: the process-main recipe's callback is \`onShutdown\`; \`onExit\` means only the scope exit mode \| Banned-word check: \`onExit\` allowed only on \`scope\` options \|

\#\# 4\. Violations in current API specs

Found by reading the declarations in \`phase2/api/\*.d.ts\` (and the defaults stated in their doc comments) on 29 Nov 2026\. The specs were not edited. Each fix is a proposal for the reconciliation pass; fixes that depend on a choice say so.

Since the evening review some of these exports no longer exist and some belong to recipes instead of packages. Such rows carry a marker in their last cell, and §4.8 lists them all. A marker never deletes a finding: "moot" says why the fix is no longer needed, "carried to recipe code" says where the finding now applies.

\#\#\# 4.1 Positional \`signal\` (PC-102, PC-029)

\| V \| Export (file) \| Today \| Proposed fix \|  
\|---\|---\|---\|---\|  
\| V-01 \| \`Clock.sleep\` (core.d.ts) \| \`sleep(ms, signal?)\` \| \`sleep(ms, options?: SleepOptions)\`, the same as \`OpContext.sleep\` \|  
\| V-02 \| \`FakeClock.sleep\` (test.d.ts) \| \`sleep(ms, signal?)\` \| follows V-01 \|  
\| V-03 \| \`Sender.send\` (sync.d.ts) \| \`send(value, signal?)\` \| \`send(value, options?: { signal? })\` \|  
\| V-04 \| \`Receiver.receive\`, \`Subscription.receive\` (sync.d.ts) \| \`receive(signal?)\` \| \`receive(options?: { signal? })\` \|  
\| V-05 \| \`Topic.publish\` (sync.d.ts) \| \`publish(value, signal?)\` \| \`publish(value, options?: { signal? })\` \|  
\| V-06 \| \`Gate.wait\` (sync.d.ts) \| \`wait(signal?)\` \| \`wait(options?: { signal? })\` \|  
\| V-07 \| \`TaskSlot.idle\`, \`TaskMap.idle\` (sync.d.ts) \| \`idle(signal?)\` \| \`idle(options?: { signal? })\` \|  
\| V-08 \| \`Lazy\` call signature, \`Lazy.lease\`, \`Lazy.refresh\` (wire.d.ts) \| \`(signal?)\` \| \`(options?: { signal? })\` \|  
\| V-09 \| \`migrate\` (codemod.d.ts) \| long-running, no signal \| add \`signal?: AbortSignal\` to \`MigrateOptions\`. \*\*\[re-homed: DL-31\]\*\* still applies: the export is now the engine of \`upgrade\` in \`@better-effect/cli\` \|  
\| V-10 \| \`DepsSource\` (adapter-fastify.d.ts, adapter-hono.d.ts), \`ProcedureDeps\` (adapter-orpc.d.ts) \| callback \`(signal, context)\` \| \`(context, signal)\` (signal last, PC-102b); \`WorkerOptions.deps(env, signal)\` is already right. \*\*\[moot as package API: DL-05\]\*\* carried to recipe code (the HTTP and RPC route recipes, PC-116) \|  
\| V-11 \| \`BatchLoader\` (cache.d.ts) \| \`(keys, signal, ctx)\` \| \`(keys, context)\` with \`context: { signal, now, random }\` (one context object, PC-102b; also removes \`ctx\`) \|

The voice-decided \`sync\` shapes in \`CONVENTIONS.md\` (\`semaphore.acquire({ permits?, signal?, partition? })\`) already follow PC-102; V-03 to V-07 bring the rest of \`@better-effect/sync\` in line. Q-API-sync-04 (an \`iterate(signal)\` member) would become \`iterate({ signal })\`.

\#\#\# 4.2 Options position and positional primitives (PC-101, PC-022)

\| V \| Export (file) \| Today \| Proposed fix \|  
\|---\|---\|---\|---\|  
\| V-12 \| \`scope\` (core.d.ts) \| \`scope(body)\` \| \`scope(body, options?: ScopeOptions)\` with \`onExit?: "abort" \\\| "join"\` and \`abandonAfter?: number\` (voice QG-10.3, .5; spec lags the decision). \*\*\[changed: DL-28\]\*\* the default is \`"abort"\`, like Effect (Q-API-core-04 re-decided 29 Nov evening: abort), and lint \`explicit-scope-exit\` asks every call to state \`onExit\`; the finding (no options parameter) stands until the core spec is re-based \|  
\| V-13 \| \`Receiver.drain\`, \`Subscription.drain\` (sync.d.ts) \| \`drain(max?)\` \| options object; see V-28 for the name: \`tryReceiveAll(options?: { max? })\` \|  
\| V-14 \| \`Kv.set\` (cache.d.ts) \| \`set(key, value, ttlMs?)\` \| keep the shape under PC-107 (Keyv compatibility, CONVENTIONS C25) with \`@mirrors keyv\`; parameter name per C2/PC-108 \|  
\| V-15 \| \`semaphore\` (sync.d.ts) \| \`semaphore(capacity)\` \| \`semaphore({ capacity })\`, like \`channel\` and \`topic\`; leaves room for partition options (N-C10-01) \|

\#\#\# 4.3 Booleans and option names (PC-023, PC-024, PC-062)

\| V \| Export (file) \| Today \| Proposed fix \|  
\|---\|---\|---\|---\|  
\| V-16 \| \`MemoOptions.shareInFlight\` (cache.d.ts) \| boolean, default \`true\` \| \`inFlight?: "share" \\\| "separate"\`, default \`"share"\` (Q-API-cache-03 stays open for the default itself) \|  
\| V-17 \| \`RunMainOptions.report\` (adapter-node.d.ts) \| \`boolean \\\| fn\`, default \`true\` \| \`report?: "stderr" \\\| "none" \\\| ((outcome, info) \=\> void)\`, default \`"stderr"\` (Q-API-adapter-node-01 stays open for the name). \*\*\[moot as package API: DL-05\]\*\* carried to recipe code (process-main recipe R-15, PC-116) \|  
\| V-18 \| \`MapOpOptions.unordered\` (stream.d.ts) \| negated boolean \| \`order?: "source" \\\| "completion"\`, default \`"source"\` \|  
\| V-19 \| \`GateOptions.open\` (sync.d.ts) \| same word as the method \`Gate.open()\` \| \`startOpen?: boolean\`, default \`false\` \|  
\| V-20 \| \`Deferred.isDone\` (sync.d.ts) \| \`is\` prefix on a property \| \`settled\`. \*\*\[moot: DL-34\]\*\* \`deferred\` is removed from \`@better-effect/sync\`; \`Promise.withResolvers()\` is used \|  
\| V-21 \| \`Gate.isOpen\` (sync.d.ts) \| \`is\` prefix on a property \| \`closed\` (as \`Channel.closed\`, \`Topic.closed\`) \|

\#\#\# 4.4 Getters (PC-020, PC-021)

\| V \| Export (file) \| Today \| Proposed fix \|  
\|---\|---\|---\|---\|  
\| V-22 \| \`FakeClock.pending\` (test.d.ts) \| getter returning an array that changes as timers fire \| method \`pending(): number\[\]\` returning a snapshot \|

\#\#\# 4.5 Spelling, casing and abbreviations (PC-057, PC-063, PC-104)

\| V \| Export (file) \| Today \| Proposed fix \|  
\|---\|---\|---\|---\|  
\| V-23 \| \`Memoised\` (cache.d.ts); \`summarise\` (codemod.d.ts); \`catalogue\` (lint.d.ts) \| British spelling \| \`Memoized\`, \`summarize\`, \`catalog\`. \*\*\[re-homed: DL-31\]\*\* \`summarise\` is now part of the \`@better-effect/cli\` engine; the finding stands \|  
\| V-24 \| schema.d.ts: \`StandardJsonSchema\`, \`StandardJsonSchemaOptions\`, \`JsonSchemaTarget\`, \`JsonSchemaDocument\`, \`ToJsonSchemaOptions\`, \`toJsonSchema\`; adapter-ai.d.ts: \`AiFailure\`, \`AiFailureBase\`, \`AiClassifier\`, \`toAiFailure\`, \`AiRateLimited\` … \`AiError\` (8 classes), \`AiRuntimeContext\`, \`AiOutput\`, \`AiStream\`, \`SdkGenerateOptions\`; adapter-ai.mcp.d.ts: \`McpFailure\`, \`McpFailureBase\`, \`toMcpFailure\`, \`McpUnavailable\` … \`McpError\` (6 classes), \`McpToolExtras\`, \`McpToolOptions\`; adapter-orpc.d.ts: \`RpcUnavailable\` \| initialism not in capitals \| \`StandardJSONSchema\` (also the Standard Schema project's spelling), \`toJSONSchema\` (as \`JSON.parse\`, \`toJSON\`), \`AIFailure\`, \`toAIFailure\`, \`SDKGenerateOptions\`, \`MCPFailure\`, \`toMCPFailure\`, \`RPCUnavailable\`. Unchanged: \`jsonSource\`, \`mcpTool\` (initialism first). Note: the AI SDK spells \`AISDKError\`; the MCP SDK spells \`McpServer\` (mixed precedent; TAG decides). \*\*\[partly moot: DL-05\]\*\* the \`schema.d.ts\` names stand; the AI, MCP and RPC names are no longer package exports and are carried to recipe code (recipes R-07, R-08, R-14, R-18, R-19; PC-116) \|  
\| V-25 \| Abbreviations, by export (final list depends on C2): \`Op\`, \`op\`, \`AnyOp\`, \`OpSpec\`, \`OpContext\`, \`OpFailure\`, \`mapOp\`, \`opTool\`, \`opRoute\`, \`opHandler\`, \`clientOps\` (all files); \`deps\`, \`Deps\`, \`DepsOfAll\`, \`fakeDeps\`, \`DepsSource\`, \`ModelDeps\` … (all files); \`Err\`, \`err\` (core); \`Kv\` (cache); \`ttl\`, \`idleTtl\`, \`ttlMs\` (cache, wire); \`@better-effect/otel\`, \`RunContext.otelContext\` (otel); \`Db\*\`: \`DbError\`, \`DbTimeout\`, \`DbFailure\`, \`toDbFailure\`, \`DbFailureFields\`, \`DbFailureJson\`, \`TransientDbFailure\`, \`DrizzleDb\`, deps key \`db\` (adapter-sql-common, \-kysely, \-drizzle); \`io\` (\`ToJsonSchemaOptions\`, schema); \`ref\` (\`Mapping\`, codemod). Parameter names: \`ctx\` (\`Op\` call signature, \`RunArgs\`, \`mcpTool\`, \`elicit\`), \`src\` (every stream function), \`pred\` (\`filter\`, \`takeWhile\`), \`f\` (core \`map\`/\`mapError\`/\`tap\`, stream \`map\`/\`tap\`/\`scan\`/\`mapOp\`/\`switchMap\`/\`forEach\`, \`fromPromise\`), \`n\` (\`take\`), \`s\` (\`taskSlot\`, \`taskMap\`), \`inv\` (adapter-lambda, adapter-workers) \| abbreviation \| Under the recommended C2 option (b): keep \`ms\`, \`op\`, \`deps\`, \`db\`; rename \`Kv\` → \`KeyValueStore\`, \`ttl\` → \`maxAge\`, \`idleTtl\` → \`maxIdle\`, \`otel\` → \`opentelemetry\` (package \`@better-effect/opentelemetry\`, field \`telemetryContext\`), \`Err\`/\`err\` → see C2, \`io\` → \`side\`, \`ref\` → \`reference\`; parameters \`context\`, \`source\`, \`predicate\`, \`callback\` (or a name for its role: \`transform\`, \`handler\`), \`count\`, \`scope\`, \`invocation\`. \`Db\*\` class names → \`Database\*\` only under C2 option (a). \*\*\[partly moot: DL-05, DL-29\]\*\* \`opTool\`, \`opRoute\`, \`opHandler\`, \`clientOps\`, \`DepsSource\`, \`ModelDeps\`, the \`Db\*\` family and the parameter \`inv\` are names in recipes now, carried to recipe code (PC-116); the parameter \`f\` of \`fromPromise\` is moot because \`fromPromise\` is removed (DL-29); every other name in this row stands \|

\#\#\# 4.6 Duration names and units (PC-108, PC-043)

\| V \| Export (file) \| Today \| Proposed fix \|  
\|---\|---\|---\|---\|  
\| V-26 \| \`AttemptEvent.durationMs\` beside \`delay\` in the same type (schedule.d.ts); \`BatchOptions.windowMs\` (cache.d.ts); \`Kv.set\` \`ttlMs\`; \`AiRateLimited.retryAfterMs\` (adapter-ai.d.ts); \`LambdaOptions.deadlineMarginMs\`, \`LAMBDA\_DEFAULTS.deadlineMarginMs\` (adapter-lambda.d.ts); \`RunMainOptions.exitTimeoutMs\`, \`RUN\_MAIN\_DEFAULTS.exitTimeoutMs\` (adapter-node.d.ts); \`WIRE\_DEFAULTS.\*Ms\` (wire.d.ts); \`DEFAULT\_RELEASE\_DEADLINE\_MS\` (core.d.ts); lint option \`minMs\` (lint.d.ts). Without suffix today: \`releaseDeadline\`, \`leaseDrainDeadline\`, \`deadline\`, \`delay\`, \`maxDelay\`, \`elapsed\`, \`maxWait\`, \`per\` \| mixed \`Ms\` suffix \| drop the suffix: \`duration\`, \`window\`, \`maxAge\`, \`retryAfter\`, \`deadlineMargin\`, \`exitTimeout\`, \`WIRE\_DEFAULTS.backgroundDeadline\` …, \`DEFAULT\_RELEASE\_DEADLINE\`, \`minimum\`. \`Timeout.ms\` stays (a bare duration named \`ms\`). \*\*\[partly moot: DL-05\]\*\* \`AiRateLimited.retryAfterMs\`, \`LambdaOptions.deadlineMarginMs\`, \`LAMBDA\_DEFAULTS.deadlineMarginMs\`, \`RunMainOptions.exitTimeoutMs\` and \`RUN\_MAIN\_DEFAULTS.exitTimeoutMs\` are recipe names now, carried to recipe code (PC-116); the schedule, cache, wire, core and lint names stand. Note: the schedule spec's hint field \`retryAfterMs\` (DL-33, \`Retry-After\`) falls under this row too \|  
\| V-27 \| \`QueueHandlerOptions.retryDelaySeconds\` (adapter-workers.d.ts) \| seconds \| \`retryDelay\` in ms; the adapter rounds up to whole seconds for Cloudflare's \`delaySeconds\`. \`WorkersQueueMessage.retry({ delaySeconds })\` stays (host mirror, PC-107). \*\*\[moot as package API: DL-05\]\*\* carried to recipe code (Workers recipe R-16, PC-116) \|

\#\#\# 4.7 One meaning per word, one way per task (PC-061, PC-106)

\| V \| Export (file) \| Today \| Proposed fix \|  
\|---\|---\|---\|---\|  
\| V-28 \| \`drain\` \| stream \`drain(source)\` consumes and discards; \`Receiver.drain(max?)\` returns buffered items \| keep stream \`drain\`; rename the receiver member \`tryReceiveAll(options?: { max? })\` (non-waiting, PC-031) \|  
\| V-29 \| \`settle\` \| core \`settle(op)\` wraps an op into its outcome; \`Deferred.settle(result)\` completes a deferred \| \`Deferred.complete(result)\`. \*\*\[moot: DL-34\]\*\* \`deferred\` is removed, so the word \`settle\` has one meaning again \|  
\| V-30 \| \`Clock\` (core.d.ts) vs \`TimeSource\` (stream.d.ts); option \`clock\` (cache, wire) vs \`time\` (stream) \| two names for one concept, two \`sleep\` shapes \| one type \`Clock\` with \`sleep(ms, options?)\`; option name \`clock\` everywhere \|  
\| V-31 \| \`RunContext\` / parameter \`ctx\` (core.d.ts) \| the last argument of \`run\` is an options object called a context \| \`RunOptions\` and parameter \`options\`; ties to open Q-API-core-02 (context spelling), do not decide here \|  
\| V-32 \| \`LambdaOptions.onFailure\` (adapter-lambda.d.ts) \| an \`on\*\` callback whose return value becomes the response \| \`orElse: (error, event) \=\> Out\`, the word core already uses for "value instead of failure" (\`timeout\` \`orElse\`). \*\*\[moot as package API: DL-05\]\*\* carried to recipe code (Lambda recipe R-17, PC-116) \|  
\| V-33 \| \`mapOp\` (stream.d.ts) \| two overloads with different callback contracts (Promise with \`signal\` vs op with \`use\`) \| API-review item Q-PC-01 (not a user choice): keep one contract. Proposal: only the op-returning form, because it keeps typed failures; a Promise callback goes through an airlock, \`mapOp(source, (value) \=\> http((signal) \=\> …), { use })\`. \*\*\[changed: DL-29\]\*\* the earlier wording of this fix used \`fromPromise\`, which is removed; the finding stands \|  
\| V-34 \| \`collect\` (stream.d.ts) \| overlaps \`Array.fromAsync\` \| add an exception-list reason (returns an op: abortable by the run's signal, typed, works under \`fakeClock\`) or remove \|  
\| V-35 \| \`lazy()\`, \`keyed()\` (wire.d.ts), \`exponential()\` (schedule.d.ts), \`seeded()\` (test.d.ts) \| adjectives as factory names (PC-103) \| nouns: \`lazyValue\` or \`singleton\`; \`resourcePool\` (see Q-C10-02 pool); \`exponentialBackoff\`; \`seededRandom\`. \`lazy\` and \`keyed\` are accepted proposals (N-C09-05, N-C09-04): rename at reconciliation or record an exception \|  
\| V-36 \| \`cause\` fields (every failure class), \`onExit\` (voice-decided scope option), \`ExitInfo\`, \`ExitContext\`, \`exitCode\` (adapter-node.d.ts) \| words on the banned list (\`Cause\`, \`Exit\`) with no exception entry \| add exception entries: \`cause\` \= platform \`Error.cause\`; \`exit\`/\`exitCode\` \= platform \`process.exit\` / \`process.exitCode\`. \`scope\`'s \`onExit\` means "when the body returns", not a process exit: rename to \`onReturn\` or record a separate reason at API review. \*\*\[partly moot: DL-05\]\*\* \`ExitInfo\`, \`ExitContext\` and \`exitCode\` are names of the process-main recipe now, carried to recipe code (PC-116); \`cause\` and \`onExit\` stand. \`onExit\` is confirmed as the option name by DL-28; its clash with the recipe's callback of the same name is open (Q-P3-11) \|

\#\#\# 4.8 Status after the evening review (29 Nov, propagation pass)

\| Status \| Rows \| Count \|  
\|---\|---\|---\|  
\| Moot: the export is removed (\`deferred\`, DL-34) \| V-20, V-29 \| 2 \|  
\| Moot as a package API, carried to recipe code (DL-05; the finding applies to the recipe we publish, PC-116) \| V-10, V-17, V-27, V-32 \| 4 \|  
\| Partly moot: the adapter part is carried to recipe code, or a removed export drops out; the rest stands (DL-05, DL-29) \| V-24, V-25, V-26, V-36 \| 4 \|  
\| Changed or re-homed, finding stands (DL-28, DL-29, DL-31) \| V-09, V-12, V-23, V-33 \| 4 \|  
\| Unchanged \| V-01 to V-08, V-11, V-13 to V-16, V-18, V-19, V-21, V-22, V-28, V-30, V-31, V-34, V-35 \| 22 \|

No violation entry is deleted. \`runOrThrow\` (removed by DL-27) appears in no V row, so no row is moot because of it; its removal is a row of the API check instead (lint plan §3.4). The counts above are checked by \`phase3/scripts-prop/lint-migration-g8/check.mjs\`, which counts the markers in the tables.

\*\*Totals:\*\* 36 violation entries (V-01 to V-36); after the evening review 2 are moot, 4 are carried to recipe code, 4 are partly moot, 4 are changed or re-homed and 22 are unchanged (§4.8). The figures in the rest of this paragraph are those of the first reading, before the evening review. Signal: 12 members take a positional \`signal\` (V-01 to V-08), 1 long-running export takes none (V-09), 4 callback types put the signal before other parameters (V-10, V-11). 2 boolean options default to \`true\`. 3 British spellings. 5 initialisms cased wrongly (JSON, AI, MCP, RPC, SDK; 34 exports). Abbreviations: 13 export families and 8 parameter names before C2.

\#\# 5\. Choices for the user

Only rows marked CHOICE-FOR-USER. Each is one question.

\#\#\# C1 (PC-064): how are functions that make handles named?

\*\*Decided 30 Nov (DL-58): bare nouns\*\* (\`channel()\`, \`semaphore()\`).

TAG §12.5 asks for \`create…\` (new empty thing) or \`from…\` (from existing data). Our rule PC-103 says "nouns for things", and every accepted proposal uses bare nouns.

\- (a) Bare nouns (today): \`channel()\`, \`semaphore()\`, \`memo()\`, \`airlock()\`; \`from\` only for conversions. (The one conversion export, \`fromPromise\`, was removed on 29 Nov evening, DL-29, so no \`from…\` name is left in core today; the rule stays for later ones.) Record a deviation from TAG §12.5.  
\- (b) \`create\` prefix: \`createChannel()\`, \`createSemaphore()\`, \`createMemo()\` (as React \`createContext\`, Node \`createServer\`).  
\- (c) Constructors: \`new Channel()\`, \`new Semaphore()\` (TAG §6.9); handles become classes.

\*\*Recommendation: (a).\*\* It is the user's noun rule, it is shorter in every op body, all accepted proposals already use it, and (c) costs tree-shaking and adds \`this\` binding problems. An agent that guesses \`createChannel\` gets a lint fix message.

\`\`\`ts  
import { channel } from "@better-effect/sync";  
import { airlock } from "@better-effect/core";

const jobs \= channel\<Job\>({ capacity: 100 });          // (a) noun makes a thing  
const http \= airlock({ classify: toHttpFailure });     // (a) noun again: the thing calls go through  
const load \= http((signal) \=\> fetch(url, { signal })); // an op; no \`from…\` conversion is needed (DL-29)  
\`\`\`

\#\#\# C2 (PC-109): which abbreviations stay besides \`ms\`?

\*\*Decided 30 Nov (DL-58): \`ms\`, \`op\`, \`deps\`, \`db\`\*\*; initialisms (URL, HTTP) are not abbreviations.

The rule "no abbreviations except \`ms\`" (QS-34) collides with names used in every user decision (\`op\`, \`deps\`) and with names users know from Kysely and Drizzle docs (\`db\`).

\- (a) Strict: only \`ms\`. \`Op\` → \`Operation\`, \`deps\` → \`dependencies\`, \`db\` → \`database\`, \`err\` → \`failure\`, plus every rename in V-25.  
\- (b) Short reviewed list: \`ms\`, \`op\`, \`deps\`, \`db\`, \`err\` (pairs with \`ok\`), each with a one-line reason; every other short form is renamed (\`Kv\` → \`KeyValueStore\`, \`ttl\` → \`maxAge\`, \`otel\` → \`opentelemetry\`, \`ctx\` → \`context\`, \`src\` → \`source\`, \`pred\` → \`predicate\`, \`inv\` → \`invocation\`, \`io\` → \`side\`). Initialisms (JSON, URL, HTTP, SQL, AI, MCP, RPC, SDK, ID) are names, not abbreviations.  
\- (c) Wide list: (b) plus \`ttl\`, \`otel\`, \`ctx\`, \`src\`, \`kv\` as "common in the ecosystem".

\*\*Recommendation: (b).\*\* It keeps the words every snippet and decision already uses, and still removes the short forms an agent has to guess.

\`\`\`ts  
import { op } from "@better-effect/core";  
import type { KeyValueStore } from "@better-effect/cache";

const saveUser \= op\<{ errors: UniqueViolation; deps: { db: Kysely\<DB\>; store: KeyValueStore } }\>()(  
  async ({ deps, use }) \=\> {  
    await use(pg((signal) \=\> deps.db.insertInto("users").values(user).execute()));  
  },  
);  
// kept: op, deps, db, ms. Renamed: Kv \-\> KeyValueStore, ttl \-\> maxAge, ctx \-\> context, src \-\> source  
const recent \= memo(loadRecent, { maxAge: () \=\> 60\_000 }); // memo from "@better-effect/cache"; was \`ttl\`  
\`\`\`

\#\#\# C3 (PC-044): how are points in time represented?

\*\*Decided 30 Nov (DL-58): epoch-millisecond numbers\*\*, as \`Date.now()\` returns.

TAG §8.4 says use a proper timestamp type and avoid the mutable \`Date\`. \`CONVENTIONS.md\` says "timestamps Date", but the specs already return numbers (\`Clock.now()\`, \`PolicyInfo.startedAt\`, \`StoredEntry.expiresAt\`), and \`@better-effect/test\` accepts both (\`Date \| number\`). Temporal cannot be a runtime dependency (C-03).

\- (a) Numbers everywhere: wall-clock time is epoch milliseconds (\`now()\`); elapsed time is measured with \`monotonic()\`. Inputs take numbers only.  
\- (b) \`Date\` for timestamps in and out; numbers for durations.  
\- (c) Accept \`Date \| number\` on input, return numbers (today's \`test.d.ts\`).

\*\*Recommendation: (a).\*\* It matches TAG, \`Date.now()\` and \`performance.now()\`, the specs as written, and one way per task. \`Date.parse("…")\` covers readable test setup.

\`\`\`ts  
import { fakeClock } from "@better-effect/test";

const clock \= fakeClock({ now: Date.parse("2026-01-01T00:00:00Z") });  
await clock.advance(30\_000);  
const startedAt: number \= clock.now();  
\`\`\`

\#\#\# C4 (PC-110): which property tells typed failures apart?

\*\*Decided 30 Nov (DL-58): the platform \`name\` field\*\*; \`\_tag\` goes; \`recover\` keys by \`name\`.

\`Tag\` is on the QG-12 banned list, and the exception rule allows a banned word only with its platform meaning; JavaScript has no "tag" for errors. The platform tells errors apart by \`name\` (\`DOMException\` \`"AbortError"\`, \`"TimeoutError"\`). Today every failure carries both \`\_tag\` and \`name\` with the same value, which is also two ways for one task.

\- (a) Keep \`\_tag\`, \`Tagged()\`, \`TagOf\<E\>\`; change the exception rule to allow \`Tag\` with our own meaning.  
\- (b) Use \`name\` only: a helper such as \`Failure("NotFound")\` replaces \`Tagged\`, \`NameOf\<E\>\` replaces \`TagOf\<E\>\`, \`recover(op, { NotFound: … })\` is unchanged, \`toJSON\` writes \`name\`. A brand symbol (\`isFailure(x)\`) still tells our failures from other errors with the same \`name\`.  
\- (c) Use \`kind\`, the discriminant of data unions; this breaks the rule "\`kind\` for data, failures are separate" and clashes with \`Outcome.kind\`.

\*\*Recommendation: (b)\*\*, because it follows the platform and removes the duplicate field. Cost: it touches core, every failure class, lint rules (\`unique-tag\`, \`no-tag-\*\`, \`no-nonexhaustive-tag-switch\`), the transform \`tagged-errors\` of \`cli upgrade\`, and the conversion ledgers. Choose (a) if stability of the converted corpus matters more now.

\`\`\`ts  
import { Failure, op, recover } from "@better-effect/core";

class NotFound extends Failure("NotFound")\<{ id: string }\> {}

const getUser \= op\<{ errors: NotFound }\>()(async ({ fail }) \=\> fail(new NotFound({ id: "42" })));  
const safe \= recover(getUser, { NotFound: (error) \=\> ({ id: error.id, guest: true }) });  
// error.name \=== "NotFound", as DOMException uses name \=== "AbortError"  
\`\`\`

\#\# Appendix A. TAG sections not applicable or merged

Nothing is skipped silently. Section headings without rules of their own (§1, §2, §3, §4, §5, §6, §7, §8, §9, §10, §11, §12 introductions) only introduce the subsections listed in §2 or below.

\*\*Merged into another row\*\*

\| § \| Merged into \| Reason \|  
\|---\|---\|---\|  
\| 1.5 Identity in context \| PC-006 \| For a library, the identity concern reduces to data minimisation in telemetry \|  
\| 2.3 Name things thoughtfully \| PC-057 to PC-065 \| The section points to §12 \|  
\| 6.4 Accessors like properties \| PC-020 \| Same rule as §6.2 \|  
\| 7.10 Events vs observers \| PC-037 \| Same decision (\`EventTarget\` or async iterable; no custom listeners) \|  
\| 10.2.1 Some APIs only in workers \| PC-047 \| Partly: the main-thread blocking concern is browser-only; the "runs in workers" half is in PC-047 \|  
\| 11.2.1 Define algorithms clearly \| PC-053 \| Part of "specify completely" \|  
\| 11.5.1 If you must monkey patch \| PC-056 \| We never patch, so the "how to patch" guidance never triggers \|

\*\*Not applicable\*\*

\| § \| Title (short) \| Reason \|  
\|---\|---\|---\|  
\| 1.3 \| Trusted UI \| No user interface \|  
\| 1.4 \| Design for user intent \| About permission prompts for risky browser capabilities; we grant no capabilities \|  
\| 1.4.1 \| Help users decide \| Same as 1.4 (prompts and user choices in a browser) \|  
\| 1.6 \| Accessible by default \| Content and markup accessibility; we render nothing \|  
\| 2.8 \| Secure contexts \| Browser HTTPS-only gating \|  
\| 2.9 \| Hide private browsing \| Browser mode \|  
\| 2.10 \| Behaviour in private browsing \| Browser storage mode \|  
\| 2.11 \| Hide assistive technology use \| Browser and AT detection \|  
\| 2.12 \| User activation for powerful APIs \| Browser user gestures \|  
\| 2.14 \| Back/forward cache \| Browser navigation cache \|  
\| 3.1 \| Re-use HTML attribute names \| HTML markup \|  
\| 3.2 \| Space-separated attribute lists \| HTML markup \|  
\| 3.3 \| Do not pause the parser \| HTML parsing \|  
\| 3.4 \| Avoid render blocking \| Page rendering \|  
\| 3.5 \| Keep attributes in sync \| HTML content vs IDL attributes \|  
\| 3.6 \| URL attribute names (\`href\`, \`src\`) \| HTML markup \|  
\| 3.7 \| One purpose per element \| HTML elements \|  
\| 4.1 \| Split CSS properties by cascade \| CSS \|  
\| 4.2 \| CSS inheritance \| CSS \|  
\| 4.3 \| Computed value types \| CSS \|  
\| 4.4 \| CSS property and value names \| CSS-specific. Its general naming points (no abbreviations, no yes/no words) are already covered by PC-024 and PC-104 \|  
\| 7.2 \| No Promises for cancelable events \| We have no cancelable events (no \`preventDefault\` model) \|  
\| 7.5 \| Event handler attributes \| DOM \`on…\` IDL attributes \|  
\| 8.2 \| String types (\`DOMString\`, \`USVString\`, \`ByteString\`) \| WebIDL types; TypeScript has one \`string\` type \|  
\| 9.1 \| Minimal device information \| Device APIs \|  
\| 9.2 \| Device selection and enumeration \| Device APIs \|  
\| 9.3 \| Design for user needs, not the native capability \| Device APIs. The general idea is in PC-001 and PC-007 \|  
\| 9.4 \| Proactive safety for devices \| Device permissions \|  
\| 9.5 \| Adapt native APIs to the web \| Device APIs and fingerprinting \|  
\| 10.4 \| New data formats (MIME, IANA) \| We define no data format \|  
\| 10.5 \| URL fragment directives \| URLs in documents \|  
\| 10.10 \| Client Hints \| HTTP Client Hints \|  
\| 11.4 \| Interop vs implementability \| About several competing implementers of one spec; we are the only implementer \|  
\| 13 \| Other resources \| A reading list with no rules \|

\#\# Appendix B. Counts

\- TAG rows (§2): 65\. adopted 51, adopted-with-deviation 12, not-adopted 0, CHOICE-FOR-USER 2\.  
\- Own rows (§3): 10\. adopted 8, CHOICE-FOR-USER 2\.  
\- Rows added by the evening review (§3a): 6 (PC-111 to PC-116), all adopted. Own rows are now 16\.  
\- Total: adopted 65 (was 59), adopted-with-deviation 12, not-adopted 0, CHOICE-FOR-USER 4 (C1 to C4), not applicable 34 (Appendix A), merged 7\.  
\- Violations: 36 entries (V-01 to V-36). Status after the evening review (§4.8): 2 moot, 4 carried to recipe code, 4 partly moot, 4 changed or re-homed, 22 unchanged.  
\- Pending: Zephyr R6 import (DL-40, §3b): 0 rows imported.

\#\# 6\. Best practices and caveats (to discuss)

1\. \*\*The TAG text was read through a summarising fetch tool\*\*, in five overlapping parts, not as raw text. Section titles and rules are complete, but fine detail inside long sections (examples, notes) may be missing. Before freezing G8, read the raw HTML once more and check rows PC-019, PC-022 and PC-063. Source type: process note.  
2\. \*\*The source is an Editor's Draft\*\* (24 Nov 2026\) and changes often. Pin the date in this file; repeat the audit when the TAG publishes a new Note. Source type: standard (W3C TAG ED).  
3\. \*\*Most TAG rules are written for browser specs and WebIDL.\*\* Rows marked "analog" are our interpretation, not TAG guidance for libraries. Source type: own analysis.  
4\. \*\*QG-14 vs higher goals (Q-P3-01, open).\*\* The deviation rows (PC-022, PC-026, PC-031, PC-033, PC-037, PC-065) and C1 show where TAG loses to QG-12 or QG-08 today. Answering Q-P3-01 decides whether those stay. Source type: arc42 G1.  
5\. \*\*\`retryAfter\` without a suffix\*\* can be read as seconds by people who know the HTTP \`Retry-After\` header. PC-108 keeps names unit-free. The doc comment must say "ms", and \`no-suspicious-duration\` should flag values below 100 where a header value was copied. Source type: platform (HTTP header semantics) plus own analysis.  
6\. \*\*Platform overlap will grow.\*\* Iterator helpers exist for sync iterators (ES2025). Async iterator helpers are still a TC39 proposal; when they ship, stream \`map\` / \`filter\` / \`take\` become platform duplicates under PC-003 and PC-106. \`Array.fromAsync\` already overlaps \`collect\` (V-34). \`scheduler.yield()\` support differs by runtime, so \`yieldNow()\` needs its exception reason. Source type: platform (TC39 / runtime status, from general knowledge; verify before acting).  
7\. \*\*\`Keyed.clear()\` returns a Promise and \`Memoised.clear()\` returns nothing.\*\* The difference is justified (leases are disposed with I/O), but the same word now has two timings. Name it in the agent guide or rename one (\`clearAll\`?). Source type: own analysis of specs.  
8\. \*\*\`airlock\` is a metaphor\*\*, and TAG §12.4 advises against code-name-like names. The user chose it on 29 Nov, so it stays; the agent guide must define it in one sentence where it first appears. Source type: user decision plus standard.  
9\. \*\*Lint coverage.\*\* About 25 \`lint:api/\*\` rules are new. Most are small checks over \`.d.ts\` files. Casing and \`is\` prefixes come from \`@typescript-eslint/naming-convention\`; spelling and abbreviations from \`cspell\` with a project dictionary; inclusive wording from \`alex\`; API diffs from \`api-extractor\`. All are MIT, checked with \`npm view\` on 29 Nov 2026\. Per the meta-rule, each needs an agent-facing "what is wrong / how to fix" message before it gates CI. Source type: third-party (verified packages) plus voice meta-rule.  
10\. \*\*Parameter names count\*\* (QS-34). Renaming \`src\`, \`f\` and \`ctx\` does not break callers, but it changes every hover and generated doc. Do it in one pass at reconciliation, not piecemeal. Source type: arc42 G6 QS-34 plus own analysis.  
11\. \*\*Q-PC-01 (API review, not the user):\*\* which \`mapOp\` contract stays (V-33). It is recorded here so it is not silently deferred. Source type: own analysis.  
12\. \*\*Clean-room reminder:\*\* several old names (\`\_tag\`, \`Tagged\`, \`Deferred\`, \`mapError\`, \`orElse\`) came into our API through conversion batches (\`Deferred\` has since been removed, DL-34). Each is our own definition, but C4 and PC-105 are the place to check that none is kept only because Effect uses it (PC-005). Source type: project rule (G8 ST-46, clean room).

13\. \*\*The Minimum Common Web API is a moving list.\*\* WinterTC keeps adding to it, and runtimes implement it at different speeds. Pin the edition the allow-list of \`core-mcwa-only\` was generated from, and regenerate on purpose, never as a side effect. Source type: standard (Ecma TC55 / WinterTC; edition to be pinned and verified before G8 is frozen) plus own analysis of DL-36.  
14\. \*\*"Native first" needs a written reason per export, or it decays.\*\* Each of our own exports should carry the one reason that justifies it (signal, \`using\`, typed errors, Effect parity), and the API review should fail an export with none. Without the reason, the next platform release turns a justified helper into a silent duplicate (as happened to \`deferred\`, removed by DL-34). Source type: Zephyr PT-31 (adopted by DL-34) plus own analysis.  
15\. \*\*Moot is not gone.\*\* Six violation rows lost their package but not their finding: the same names will be typed again when the recipes are written. PC-116 and docs CI are where they are caught; a recipe that copies the phase 2 spec text copies its violations. Source type: own analysis (D1 DL-25 note; \`phase3/recipes-plan.md\` §5).  
16\. \*\*A CLI is an API with different habits.\*\* Flag names follow the command-line tradition (\`--no-…\`, short bin names), which PC-023 and PC-104 do not fit well. Q-PC-04 should be answered before the CLI's \`--help\` text is frozen. Source type: own analysis; industry convention (POSIX and GNU option style, from general knowledge).  
17\. \*\*R6 is pending, not skipped\*\* (DL-40, §3b). Source type: process note (user decision 29 Nov evening).  
18\. \*\*Open questions of this document:\*\* Q-PC-01 (item 11). Q-PC-02, new: PC-048 says we add no config file of our own, but the migration design reads \`be-migrate.config.ts\`; is a migration-time file an accepted exception, or should the settings move into \`package.json\`? Q-PC-03, new: does the Minimum Common Web API rule (PC-111) cover only core (DL-36 wording), or the root entry of every package that PC-047 says runs everywhere? Q-PC-04, new: do the QG-14 rows apply to the CLI's commands and flags, or only to the library API (PC-115)? None is decided here. Source type: own analysis.  
